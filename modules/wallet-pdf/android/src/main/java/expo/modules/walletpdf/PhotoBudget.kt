package expo.modules.walletpdf

import kotlin.math.sqrt

internal data class PhotoDecodePlan(
  val inSampleSize: Int,
  val targetWidth: Int? = null,
  val targetHeight: Int? = null,
)

/** Pure sizing math shared by the Android decoder and JVM regression tests. */
internal object PhotoBudget {
  // `PdfDocument` keeps every page's pixels in memory until `writeTo()` runs, so a card with
  // many proof photos must bound their TOTAL decoded pixel count, not just each one's — this is
  // a budget on decoded pixels, not a target for measured process RSS, which also carries the
  // rest of the app and whatever the platform keeps beyond this module's own allocations.
  // Budgeted at worst-case ARGB_8888 (4 bytes/pixel, in case a rotated photo can't keep the
  // RGB_565 config requested below): ~160 MiB across the whole card regardless of photo count.
  const val CARD_PIXEL_BUDGET = 42_000_000L
  // A camera photo is capped at this on its longer side; imported files can exceed it.
  const val MAX_PHOTO_SIDE = 2048
  // Floor for the CHEAP, coarse power-of-two decode step only (plan()'s sampling loop): never
  // decode coarser than this, so the exact final scale below never starts from a much bigger
  // bitmap than it needs. The budget above is the hard ceiling, so the final scale (fitDecoded())
  // is not held to this floor — it can land a photo below 768px when enough photos require it.
  const val MIN_PHOTO_SIDE = 768

  fun plan(width: Int, height: Int, perPhotoBudget: Long): PhotoDecodePlan {
    require(width > 0 && height > 0 && perPhotoBudget > 0)
    var sample = 1
    while (true) {
      val side = maxOf(width, height) / sample
      val area = width.toLong() * height / (sample.toLong() * sample)
      if ((side <= MAX_PHOTO_SIDE && area <= perPhotoBudget) || side / 2 < MIN_PHOTO_SIDE) break
      sample *= 2
    }
    val coarseWidth = maxOf(1, width / sample)
    val coarseHeight = maxOf(1, height / sample)
    return fitDecoded(sample, coarseWidth, coarseHeight, perPhotoBudget)
  }

  fun fitDecoded(sample: Int, width: Int, height: Int, perPhotoBudget: Long): PhotoDecodePlan {
    require(sample > 0 && width > 0 && height > 0 && perPhotoBudget > 0)
    val area = width.toLong() * height
    if (area <= perPhotoBudget) return PhotoDecodePlan(sample)
    val scale = sqrt(perPhotoBudget.toDouble() / area).coerceAtMost(1.0)
    return PhotoDecodePlan(sample, maxOf(1, (width * scale).toInt()), maxOf(1, (height * scale).toInt()))
  }
}
