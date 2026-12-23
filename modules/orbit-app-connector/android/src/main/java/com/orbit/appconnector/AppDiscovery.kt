package com.orbit.appconnector

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * PackageManager discovery for launchable apps.
 *
 * Only information the person can already see in their launcher is returned:
 * package name, label, category, the standard actions the app accepts, and a
 * cached icon. Android 11 package visibility is satisfied by the `<queries>`
 * block in this module's manifest; `QUERY_ALL_PACKAGES` is never requested.
 */
class AppDiscovery(private val context: Context) {
  private val packageManager: PackageManager = context.packageManager

  data class AppInfo(
    val packageName: String,
    val appName: String,
    val category: String,
    val actions: List<String>,
    val iconUri: String?,
    val systemApp: Boolean,
  )

  fun listLaunchableApps(): List<AppInfo> {
    val launchIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    @Suppress("DEPRECATION")
    val resolved = packageManager.queryIntentActivities(launchIntent, 0)
    val seen = mutableSetOf<String>()
    val apps = mutableListOf<AppInfo>()

    for (entry in resolved) {
      val applicationInfo = entry.activityInfo?.applicationInfo ?: continue
      val packageName = applicationInfo.packageName

      if (packageName == context.packageName || !seen.add(packageName)) {
        continue
      }

      val systemApp = (applicationInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0
      val updatedSystemApp =
        (applicationInfo.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
      val actions = supportedActions(packageName)

      // Keep every user-installed app, updated system apps, and preinstalled
      // apps that actually handle one of the core communication actions
      // (the default SMS app, dialer or mail client, for example).
      if (systemApp && !updatedSystemApp && actions.none { it in CORE_ACTIONS }) {
        continue
      }

      apps.add(
        AppInfo(
          packageName = packageName,
          appName = runCatching { packageManager.getApplicationLabel(applicationInfo).toString() }
            .getOrDefault(packageName),
          category = categoryFor(applicationInfo, actions),
          actions = actions,
          iconUri = cacheIcon(applicationInfo),
          systemApp = systemApp,
        )
      )
    }

    return apps.sortedBy { it.appName.lowercase() }
  }

  private fun supportedActions(packageName: String): List<String> {
    val actions = mutableListOf<String>()

    if (
      canResolve(packageName, sendTo("smsto:")) ||
      canResolve(packageName, sendText())
    ) {
      actions.add("send_message")
    }
    if (
      canResolve(packageName, sendTo("mailto:")) ||
      canResolve(packageName, Intent(Intent.ACTION_SEND).setType("message/rfc822"))
    ) {
      actions.add("compose_email")
    }
    if (canResolve(packageName, Intent(Intent.ACTION_DIAL, Uri.parse("tel:")))) {
      actions.add("call")
    }
    if (canResolve(packageName, Intent(Intent.ACTION_VIEW, Uri.parse("https://")))) {
      actions.add("open_url")
    }
    if (canResolve(packageName, Intent("android.intent.action.CREATE_NOTE").setType("text/plain"))) {
      actions.add("create_note")
    }
    if (canResolve(packageName, sendText())) {
      actions.add("share")
    }

    actions.add("launch")
    return actions
  }

  private fun sendText(): Intent =
    Intent(Intent.ACTION_SEND).setType("text/plain")

  private fun sendTo(scheme: String): Intent =
    Intent(Intent.ACTION_SENDTO, Uri.parse(scheme))

  private fun canResolve(packageName: String, intent: Intent): Boolean {
    intent.setPackage(packageName)
    @Suppress("DEPRECATION")
    val matches = packageManager.queryIntentActivities(intent, 0)
    return matches.any { it.activityInfo?.packageName == packageName }
  }

  private fun categoryFor(applicationInfo: ApplicationInfo, actions: List<String>): String {
    if ("send_message" in actions && "call" in actions) return "messaging"
    if ("compose_email" in actions) return "email"
    if ("call" in actions) return "phone"
    if ("open_url" in actions) return "browser"
    if ("share" in actions) return "share"

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      when (applicationInfo.category) {
        ApplicationInfo.CATEGORY_SOCIAL -> return "social"
        ApplicationInfo.CATEGORY_PRODUCTIVITY -> return "productivity"
        ApplicationInfo.CATEGORY_MAPS -> return "maps"
        ApplicationInfo.CATEGORY_NEWS -> return "news"
        ApplicationInfo.CATEGORY_AUDIO -> return "audio"
        ApplicationInfo.CATEGORY_VIDEO -> return "video"
        ApplicationInfo.CATEGORY_IMAGE -> return "image"
        ApplicationInfo.CATEGORY_GAME -> return "game"
      }
    }

    return "app"
  }

  /**
   * Icons are written once per app version into the app cache and returned as
   * file URIs. Nothing is uploaded; deleting the cache only costs one redraw.
   */
  private fun cacheIcon(applicationInfo: ApplicationInfo): String? {
    return runCatching {
      val directory = File(context.cacheDir, ICON_DIRECTORY).apply { mkdirs() }
      @Suppress("DEPRECATION")
      val versionKey =
        runCatching { packageManager.getPackageInfo(applicationInfo.packageName, 0).lastUpdateTime }
          .getOrDefault(0L)
      val file = File(directory, "${applicationInfo.packageName}-$versionKey.png")

      if (file.exists() && file.length() > 0) {
        return@runCatching Uri.fromFile(file).toString()
      }

      val drawable = packageManager.getApplicationIcon(applicationInfo)
      val width = drawable.intrinsicWidth.takeIf { it > 0 }?.coerceAtMost(ICON_MAX_PX) ?: ICON_MAX_PX
      val height =
        drawable.intrinsicHeight.takeIf { it > 0 }?.coerceAtMost(ICON_MAX_PX) ?: ICON_MAX_PX
      val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      drawable.setBounds(0, 0, canvas.width, canvas.height)
      drawable.draw(canvas)
      FileOutputStream(file).use { output ->
        bitmap.compress(Bitmap.CompressFormat.PNG, 90, output)
      }
      bitmap.recycle()

      // One icon per package: drop the previous version's file.
      directory
        .listFiles()
        ?.filter { it.name.startsWith("${applicationInfo.packageName}-") && it != file }
        ?.forEach { it.delete() }

      Uri.fromFile(file).toString()
    }.getOrNull()
  }

  fun toJson(app: AppInfo): JSONObject =
    JSONObject()
      .put("packageName", app.packageName)
      .put("appName", app.appName)
      .put("category", app.category)
      .put("actions", JSONArray(app.actions))
      .put("iconUri", app.iconUri ?: JSONObject.NULL)
      .put("systemApp", app.systemApp)

  companion object {
    private const val ICON_DIRECTORY = "orbit_app_icons"
    private const val ICON_MAX_PX = 144
    private val CORE_ACTIONS = setOf("send_message", "compose_email", "call")
  }
}
