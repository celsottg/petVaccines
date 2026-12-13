package expo.modules.walletpdf

import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

// A WebView can ask the system font provider to download fonts even for local HTML.
class WalletPdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WalletPdf")
    AsyncFunction("render") { json: String ->
      val file = File.createTempFile("wallet-", ".pdf", appContext.cacheDirectory)
      try {
        val document = PdfDocument()
        try {
          val photos = File(appContext.persistentFilesDirectory, "photos")
          WalletPages(document, photos).draw(JSONObject(json))
          file.outputStream().use { document.writeTo(it) }
        } finally {
          document.close()
        }
        Uri.fromFile(file).toString()
      } catch (error: Throwable) {
        file.delete()
        throw error
      }
    }
  }
}

// A4, in PostScript points.
private const val WIDTH = 595
private const val HEIGHT = 842
private const val MARGIN = 40
private const val CONTENT = WIDTH - 2 * MARGIN
private const val BOTTOM = HEIGHT - MARGIN
private const val PAD = 4

private class WalletPages(private val pdf: PdfDocument, private val photos: File) {
  private var page: PdfDocument.Page? = null
  private var y = MARGIN
  private val canvas get() = checkNotNull(page).canvas
  private val border = Paint().apply { style = Paint.Style.STROKE; strokeWidth = 0.6f }
  private val shade = Paint().apply { color = Color.rgb(238, 238, 238) }

  private fun nextPage() {
    page?.let { pdf.finishPage(it) }
    page = pdf.startPage(PdfDocument.PageInfo.Builder(WIDTH, HEIGHT, pdf.pages.size + 1).create())
    y = MARGIN
  }

  private fun layout(text: String, width: Int, size: Float, bold: Boolean): StaticLayout {
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = size
      typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }
    return StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(false).build()
  }

  // Split oversized cells only at whole line boundaries. Each column may wrap
  // differently, so advance its own line cursor when a row spans pages.
  private fun row(values: List<String>, widths: List<Int>, headers: Int = 0,
                  size: Float = 10f, table: Boolean = true, repeatHeader: (() -> Unit)? = null) {
    val cells = values.mapIndexed { i, value -> layout(value, widths[i] - PAD * 2, size, i < headers) }
    val lines = IntArray(cells.size)
    if (y + cells.maxOf { it.height } + PAD * 2 > BOTTOM && y > MARGIN) {
      nextPage()
      repeatHeader?.invoke()
    }
    while (true) {
      val space = BOTTOM - y - PAD * 2
      val ends = cells.mapIndexed { i, cell ->
        var end = lines[i]
        while (end < cell.lineCount && cell.getLineTop(end + 1) - cell.getLineTop(lines[i]) <= space) end++
        end
      }
      val height = cells.indices.maxOf { i -> cells[i].getLineTop(ends[i]) - cells[i].getLineTop(lines[i]) }
      check(height > 0) { "PDF row has no room for text" }
      var x = MARGIN
      cells.forEachIndexed { i, cell ->
        val bounds = RectF(x.toFloat(), y.toFloat(), (x + widths[i]).toFloat(), (y + height + PAD * 2).toFloat())
        if (table) {
          if (i < headers) canvas.drawRect(bounds, shade)
          canvas.drawRect(bounds, border)
        }
        if (ends[i] > lines[i]) {
          canvas.save()
          canvas.translate(bounds.left + PAD, bounds.top + PAD)
          canvas.clipRect(0, 0, widths[i] - PAD * 2, cell.getLineTop(ends[i]) - cell.getLineTop(lines[i]))
          canvas.translate(0f, -cell.getLineTop(lines[i]).toFloat())
          cell.draw(canvas)
          canvas.restore()
        }
        lines[i] = ends[i]
        x += widths[i]
      }
      y += height + PAD * 2
      if (cells.indices.all { lines[it] == cells[it].lineCount }) break
      nextPage()
      repeatHeader?.invoke()
    }
  }

  private fun text(value: String, size: Float, bold: Boolean = false) {
    row(listOf(value), listOf(CONTENT), if (bold) 1 else 0, size, table = false)
  }

  private fun photo(name: String, missing: String, last: Boolean) {
    val file = File(photos, name)
    val bitmap = if (file.parentFile == photos && name.endsWith(".jpg") && file.isFile) {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.path, bounds)
      // Imported files can be larger than the camera's 2048px limit.
      val options = BitmapFactory.Options().apply { inSampleSize = 1 }
      while (maxOf(bounds.outWidth, bounds.outHeight) / options.inSampleSize > 2048) {
        options.inSampleSize *= 2
      }
      BitmapFactory.decodeFile(file.path, options)
    } else null
    if (bitmap == null) return text(missing, 10f)
    try {
      if (BOTTOM - y < 100) nextPage()
      val available = BOTTOM - y - if (last) 64 else 0
      val scale = minOf(CONTENT.toFloat() / bitmap.width, available.toFloat() / bitmap.height)
      val left = (WIDTH - bitmap.width * scale) / 2f
      val rect = RectF(left, y.toFloat(), WIDTH - left, y + bitmap.height * scale)
      canvas.drawBitmap(bitmap, null, rect, Paint(Paint.FILTER_BITMAP_FLAG))
      y = rect.bottom.toInt() + 1
    } finally {
      bitmap.recycle()
    }
  }

  fun draw(card: JSONObject) {
    try {
      nextPage()
      text(card.getString("title"), 16f, true)
      card.getJSONArray("profile").rows { row(it, listOf(145, CONTENT - 145), headers = 1) }
      card.getString("archived").takeIf { it.isNotEmpty() }?.let { text(it, 11f, true) }
      y += 14
      val widths = listOf(91, 68, 68, 57, 65, 97, 69)
      val header = { row(card.getJSONArray("columns").strings(), widths, headers = 7, size = 9f) }
      if (BOTTOM - y < 70) nextPage()
      header()
      card.getJSONArray("records").rows { row(it, widths, size = 9f, repeatHeader = header) }
      val figures = card.getJSONArray("figures")
      for (i in 0 until figures.length()) {
        nextPage()
        val figure = figures.getJSONObject(i)
        text(card.getString("photosTitle"), 13f, true)
        text(figure.getString("caption"), 11f)
        photo(figure.getJSONObject("photo").getString("file"), card.getString("photoMissing"), i == figures.length() - 1)
      }
      y += 12
      if (BOTTOM - y < 52) nextPage()
      text(card.getString("generated"), 9f)
      text(card.getString("notice"), 9f)
    } finally {
      page?.let { pdf.finishPage(it) }
    }
  }

  private fun JSONArray.strings() = List(length()) { getString(it) }
  private fun JSONArray.rows(drawRow: (List<String>) -> Unit) {
    for (i in 0 until length()) drawRow(getJSONArray(i).strings())
  }
}
