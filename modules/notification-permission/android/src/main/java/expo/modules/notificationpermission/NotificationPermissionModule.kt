package expo.modules.notificationpermission

import android.Manifest
import android.content.pm.PackageManager
import androidx.core.app.ActivityCompat
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NotificationPermissionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NotificationPermission")

    AsyncFunction("requestAsync") { promise: Promise ->
      val activity = appContext.currentActivity
      val permissionActivity = activity as? PermissionAwareActivity
      if (activity == null || permissionActivity == null) {
        promise.reject("ERR_NO_ACTIVITY", "No permission-aware activity", null)
      } else {
          val permission = Manifest.permission.POST_NOTIFICATIONS
          if (ActivityCompat.shouldShowRequestPermissionRationale(activity, permission)) {
            promise.resolve("denied")
          } else {
            permissionActivity.requestPermissions(arrayOf(permission), 8173, PermissionListener { _, _, results ->
              val result = when {
                results.firstOrNull() == PackageManager.PERMISSION_GRANTED -> "granted"
                ActivityCompat.shouldShowRequestPermissionRationale(activity, permission) -> "denied"
                else -> "dismissed"
              }
              promise.resolve(result)
              true
            })
          }
      }
    }.runOnQueue(Queues.MAIN)
  }
}
