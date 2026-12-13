package expo.modules.walletpdf

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PhotoBudgetTest {
  @Test fun `45 square photos fit close to the shared budget`() {
    assertCardFits(1535, 1535, 45)
  }

  @Test fun `180 landscape photos fit even below the coarse legibility floor`() {
    val plan = PhotoBudget.plan(2048, 1536, PhotoBudget.CARD_PIXEL_BUDGET / 180)
    assertTrue(plan.targetWidth!! < PhotoBudget.MIN_PHOTO_SIDE)
    assertCardFits(2048, 1536, 180)
  }

  @Test fun `five typical photos need no reduction`() {
    val plan = PhotoBudget.plan(2048, 1536, PhotoBudget.CARD_PIXEL_BUDGET / 5)
    assertEquals(1, plan.inSampleSize)
    assertEquals(null, plan.targetWidth)
    assertEquals(null, plan.targetHeight)
  }

  @Test fun `truncated final scale never exceeds its pixel budget`() {
    for (count in listOf(45, 180)) {
      val budget = PhotoBudget.CARD_PIXEL_BUDGET / count
      val plan = PhotoBudget.plan(2048, 1536, budget)
      if (plan.targetWidth != null) {
        assertTrue(plan.targetWidth.toLong() * plan.targetHeight!! <= budget)
      }
    }
  }

  private fun assertCardFits(width: Int, height: Int, count: Int) {
    val budget = PhotoBudget.CARD_PIXEL_BUDGET / count
    val plan = PhotoBudget.plan(width, height, budget)
    val finalWidth = plan.targetWidth ?: (width / plan.inSampleSize)
    val finalHeight = plan.targetHeight ?: (height / plan.inSampleSize)
    val totalPixels = finalWidth.toLong() * finalHeight * count
    assertTrue("$totalPixels exceeds shared budget", totalPixels <= PhotoBudget.CARD_PIXEL_BUDGET)
    assertTrue("$totalPixels should use most of the budget", totalPixels >= 41_000_000L)
  }
}
