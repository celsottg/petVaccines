package expo.modules.walletpdf

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.media.ExifInterface
import android.net.Uri
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.sqrt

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

// The trailing "generated on"/"notice" lines, measured: the minimum room they need together so
// they are never split across pages.
private const val FOOTER_SPACE = 52
// The gap drawn between the photos section and the footer.
private const val FOOTER_GAP = 12
// Reserved below the last photo so the footer always lands on the same page as it: the footer's
// own space and the gap before it, plus the `+1` every photo placement nudges `y` by below.
private const val LAST_PHOTO_RESERVE = FOOTER_SPACE + FOOTER_GAP + 1

// A camera photo is capped at this on its longer side; imported files can exceed it.
private const val MAX_PHOTO_SIDE = 2048
// Never shrink a photo's longer side past this to stay within the budget below: legibility of
// stamps, dates and handwriting matters more than the last few megabytes.
private const val MIN_PHOTO_SIDE = 768
// `PdfDocument` keeps every page's pixels in memory until `writeTo()` runs, so a card with many
// proof photos must bound their TOTAL decoded size, not just each one's. Budgeted at worst-case
// ARGB_8888 (4 bytes/pixel, in case a rotated photo can't keep the RGB_565 config requested
// below): ~160 MiB across the whole card regardless of how many photos it holds.
private const val CARD_PHOTO_PIXEL_BUDGET = 42_000_000L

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

  // EXIF orientation of a JPEG `BitmapFactory` never applies on its own; a missing or unreadable
  // tag is treated as already upright.
  private fun orientationOf(file: File): Int = try {
    ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
  } catch (error: Exception) {
    ExifInterface.ORIENTATION_NORMAL
  }

  // The rotations and mirror reflections EXIF orientation 2-8 can describe.
  private fun orientationMatrix(orientation: Int): Matrix? = when (orientation) {
    ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> Matrix().apply { postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_180 -> Matrix().apply { postRotate(180f) }
    ExifInterface.ORIENTATION_FLIP_VERTICAL -> Matrix().apply { postRotate(180f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_TRANSPOSE -> Matrix().apply { postRotate(90f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_90 -> Matrix().apply { postRotate(90f) }
    ExifInterface.ORIENTATION_TRANSVERSE -> Matrix().apply { postRotate(-90f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_270 -> Matrix().apply { postRotate(-90f) }
    else -> null
  }

  // `BitmapFactory`'s `inSampleSize` only halves on each step, so it can overshoot the budget by
  // a lot right when the next halving would cross the legibility floor (45 near-square photos on
  // a 45-photo card land on exactly that step). A coarse power-of-two decode gets as close as the
  // floor allows, cheaply, to avoid decoding a much bigger bitmap than needed; an exact final
  // scale then closes the gap to the real budget. The budget is the hard ceiling (it is what
  // keeps a large card from exhausting memory), so unlike the coarse step, the final scale is
  // NOT held to the floor: it can go below it when a card has enough photos to require that.
  private fun decodeBudgeted(file: File, perPhotoBudget: Long): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    // Imported files can be larger than the camera's 2048px limit.
    val options = BitmapFactory.Options().apply {
      inSampleSize = 1
      inPreferredConfig = Bitmap.Config.RGB_565 // proof photos are always opaque JPEGs
    }
    while (true) {
      val side = maxOf(bounds.outWidth, bounds.outHeight) / options.inSampleSize
      val area = bounds.outWidth.toLong() * bounds.outHeight / (options.inSampleSize.toLong() * options.inSampleSize)
      if ((side <= MAX_PHOTO_SIDE && area <= perPhotoBudget) || side / 2 < MIN_PHOTO_SIDE) break
      options.inSampleSize *= 2
    }
    val coarse = BitmapFactory.decodeFile(file.path, options) ?: return null
    val area = coarse.width.toLong() * coarse.height
    if (area <= perPhotoBudget) return coarse
    val scale = sqrt(perPhotoBudget.toDouble() / area).coerceAtMost(1.0)
    // Truncated, not rounded: the scaled area must never land above the budget.
    val targetWidth = maxOf(1, (coarse.width * scale).toInt())
    val targetHeight = maxOf(1, (coarse.height * scale).toInt())
    return Bitmap.createScaledBitmap(coarse, targetWidth, targetHeight, true).also { scaled ->
      if (scaled !== coarse) coarse.recycle()
    }
  }

  private fun photo(name: String, missing: String, last: Boolean, totalPhotos: Int) {
    val file = File(photos, name)
    // The whole card's photos must fit a shared memory budget, not just each one (see the
    // budget constant's own comment).
    val decoded = if (file.parentFile == photos && name.endsWith(".jpg") && file.isFile) {
      decodeBudgeted(file, CARD_PHOTO_PIXEL_BUDGET / maxOf(totalPhotos, 1))
    } else null
    if (decoded == null) return text(missing, 10f)
    // Orientation is applied before sizing: a 90/270 rotation swaps which side is which, and the
    // scale-to-fit below must use the upright dimensions.
    val bitmap = orientationMatrix(orientationOf(file))?.let { matrix ->
      Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true).also { oriented ->
        if (oriented !== decoded) decoded.recycle()
      }
    } ?: decoded
    try {
      if (BOTTOM - y < 100) nextPage()
      val available = BOTTOM - y - if (last) LAST_PHOTO_RESERVE else 0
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
        photo(figure.getJSONObject("photo").getString("file"), card.getString("photoMissing"), i == figures.length() - 1, figures.length())
      }
      y += FOOTER_GAP
      if (BOTTOM - y < FOOTER_SPACE) nextPage()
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
