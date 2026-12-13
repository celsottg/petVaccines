package expo.modules.walletpdf

import kotlin.math.sqrt

internal data class PhotoDecodePlan(
  val inSampleSize: Int,
  val targetWidth: Int? = null,
  val targetHeight: Int? = null,
)

/** Pure sizing math shared by the Android decoder and JVM regression tests. */
internal object PhotoBudget {
  const val CARD_PIXEL_BUDGET = 42_000_000L
  const val MAX_PHOTO_SIDE = 2048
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
