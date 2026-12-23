package com.orbit.appconnector

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import android.accessibilityservice.AccessibilityServiceInfo
import org.json.JSONArray
import org.json.JSONObject

/**
 * Builds and launches Android intents from a small, declarative spec.
 *
 * The spec is never trusted: only a fixed action set, a fixed scheme per
 * action, bounded primitive extras and an explicit package are accepted.
 * `ACTION_CALL` is not in the set, so a call can only open the dialer.
 */
class IntentRouting(private val context: Context) {
  private val packageManager: PackageManager = context.packageManager

  private class SpecError(val code: String, message: String) : Exception(message)

  private data class IntentSpec(
    val action: String,
    val packageName: String?,
    val dataUri: String?,
    val mimeType: String?,
    val categories: List<String>,
    val extras: JSONObject,
  )

  fun resolve(rawSpec: String): String =
    try {
      val spec = parse(rawSpec)
      val intent = build(spec)
      val resolution = resolveActivity(intent)
        ?: return unresolved(spec)

      okEnvelope(resolution)
    } catch (error: SpecError) {
      errorEnvelope(error.code, error.message ?: error.code)
    } catch (error: Exception) {
      errorEnvelope("invalid_request", error.message ?: "The intent request is invalid.")
    }

  fun send(rawSpec: String): String =
    try {
      val spec = parse(rawSpec)
      val intent = build(spec)
      val resolution = resolveActivity(intent) ?: return unresolved(spec)

      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (spec.action == Intent.ACTION_MAIN) {
        intent.addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
      }

      context.startActivity(intent)
      okEnvelope(resolution.put("opened", true))
    } catch (error: SpecError) {
      errorEnvelope(error.code, error.message ?: error.code)
    } catch (error: ActivityNotFoundException) {
      errorEnvelope("no_receiver", "No app on this device accepts this action.")
    } catch (error: SecurityException) {
      errorEnvelope("blocked_by_android", "Android blocked this action for ORBIT.")
    } catch (error: Exception) {
      errorEnvelope("launch_failed", error.message ?: "The app could not be opened.")
    }

  fun accessibilityFallbackAvailable(): Boolean {
    val manager =
      context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
        ?: return false

    return manager
      .getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
      .any { it.resolveInfo?.serviceInfo?.packageName == context.packageName }
  }

  fun openAccessibilitySettings(): Boolean =
    try {
      context.startActivity(
        Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
      true
    } catch (_: Exception) {
      false
    }

  private fun parse(rawSpec: String): IntentSpec {
    val value =
      try {
        JSONObject(rawSpec)
      } catch (error: Exception) {
        throw SpecError("invalid_json", "The intent request is not JSON.")
      }

    val action = value.optString("action").trim()
    if (action !in ALLOWED_ACTIONS) {
      throw SpecError("action_not_allowed", "That Android action is not supported.")
    }

    val packageName =
      (if (value.isNull("packageName")) "" else value.optString("packageName"))
        .trim()
        .takeIf { it.isNotEmpty() }
        ?.also {
          if (!PACKAGE_PATTERN.matches(it) || it.length > MAX_PACKAGE_LENGTH) {
            throw SpecError("invalid_package", "The package name is invalid.")
          }
        }

    if (action == Intent.ACTION_MAIN && packageName == null) {
      throw SpecError("invalid_package", "Opening an app requires a package name.")
    }

    val dataUri =
      (if (value.isNull("dataUri")) "" else value.optString("dataUri"))
        .trim()
        .takeIf { it.isNotEmpty() }
    if (dataUri != null) {
      val uri =
        try {
          Uri.parse(dataUri)
        } catch (_: Exception) {
          throw SpecError("invalid_data", "The data URI is invalid.")
        }
      val scheme = uri.scheme?.lowercase()
      val schemeAllowed =
        when (action) {
          Intent.ACTION_VIEW ->
            scheme == "https" ||
              scheme == "http" ||
              (
                scheme != null &&
                  CUSTOM_SCHEME_PATTERN.matches(scheme) &&
                  scheme !in DENIED_SCHEMES
                )
          Intent.ACTION_SENDTO -> scheme == "smsto" || scheme == "mailto" || scheme == "tel"
          Intent.ACTION_DIAL -> scheme == "tel"
          else -> false
        }
      if (scheme == null || !schemeAllowed) {
        throw SpecError("invalid_data", "That URI scheme is not allowed for this action.")
      }
      if (dataUri.length > MAX_DATA_URI_LENGTH) {
        throw SpecError("invalid_data", "The data URI is too long.")
      }
    }

    val mimeType =
      (if (value.isNull("mimeType")) "" else value.optString("mimeType"))
        .trim()
        .takeIf { it.isNotEmpty() }
    if (mimeType != null && mimeType !in ALLOWED_MIME_TYPES) {
      throw SpecError("invalid_mime", "That content type is not supported.")
    }

    val categories = mutableListOf<String>()
    val rawCategories = value.optJSONArray("categories")
    if (rawCategories != null) {
      if (rawCategories.length() > MAX_CATEGORIES) {
        throw SpecError("invalid_categories", "Too many intent categories.")
      }
      for (index in 0 until rawCategories.length()) {
        val category = rawCategories.optString(index)
        if (category !in ALLOWED_CATEGORIES) {
          throw SpecError("invalid_categories", "That intent category is not allowed.")
        }
        categories.add(category)
      }
    }

    val extras = value.optJSONObject("extras") ?: JSONObject()
    validateExtras(extras)

    return IntentSpec(action, packageName, dataUri, mimeType, categories, extras)
  }

  private fun validateExtras(extras: JSONObject) {
    if (extras.length() > MAX_EXTRAS) {
      throw SpecError("invalid_extras", "Too many intent extras.")
    }

    val keys = extras.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      if (key.length > MAX_EXTRA_KEY || !EXTRA_KEY_PATTERN.matches(key)) {
        throw SpecError("invalid_extras", "An intent extra has an invalid key.")
      }

      when (val item = extras.opt(key)) {
        is String -> if (item.length > MAX_EXTRA_TEXT) {
          throw SpecError("invalid_extras", "An intent extra is too long.")
        }
        is Boolean, is Number -> Unit
        is JSONArray -> {
          if (item.length() > MAX_EXTRA_ARRAY) {
            throw SpecError("invalid_extras", "An intent extra list is too long.")
          }
          for (index in 0 until item.length()) {
            val entry = item.opt(index)
            if (entry !is String || entry.length > MAX_EXTRA_ARRAY_TEXT) {
              throw SpecError("invalid_extras", "Intent extra lists may only contain short strings.")
            }
          }
        }
        else -> throw SpecError("invalid_extras", "An intent extra has an unsupported type.")
      }
    }
  }

  private fun build(spec: IntentSpec): Intent {
    val intent = Intent(spec.action)

    if (spec.dataUri != null && spec.mimeType != null) {
      intent.setDataAndType(Uri.parse(spec.dataUri), spec.mimeType)
    } else if (spec.dataUri != null) {
      intent.data = Uri.parse(spec.dataUri)
    } else if (spec.mimeType != null) {
      intent.type = spec.mimeType
    }

    spec.packageName?.let { intent.setPackage(it) }
    for (category in spec.categories) {
      intent.addCategory(category)
    }

    val keys = spec.extras.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      when (val value = spec.extras.opt(key)) {
        is String -> intent.putExtra(key, value)
        is Boolean -> intent.putExtra(key, value)
        is Int -> intent.putExtra(key, value)
        is Long -> intent.putExtra(key, value)
        is Double -> intent.putExtra(key, value)
        is JSONArray -> {
          val list = ArrayList<String>()
          for (index in 0 until value.length()) {
            list.add(value.optString(index))
          }
          intent.putStringArrayListExtra(key, list)
        }
      }
    }

    return intent
  }

  private fun resolveActivity(intent: Intent): JSONObject? {
    @Suppress("DEPRECATION")
    val resolution = packageManager.resolveActivity(intent, 0) ?: return null
    val activityInfo = resolution.activityInfo ?: return null
    val label =
      runCatching { resolution.loadLabel(packageManager).toString() }
        .getOrDefault(activityInfo.packageName)

    return JSONObject()
      .put("packageName", activityInfo.packageName)
      .put("activityName", activityInfo.name)
      .put("label", label)
  }

  private fun unresolved(spec: IntentSpec): String {
    val packageName = spec.packageName
      ?: return errorEnvelope("no_receiver", "No app on this device accepts this action.")

    val visible =
      try {
        packageManager.getApplicationInfo(packageName, 0)
        true
      } catch (_: PackageManager.NameNotFoundException) {
        false
      }

    return if (visible) {
      errorEnvelope(
        "no_receiver",
        "The app is installed, but it does not accept this action.",
      )
    } else {
      errorEnvelope(
        "app_unavailable",
        "The app is not installed, or Android package visibility hides it from ORBIT.",
      )
    }
  }

  companion object {
    private const val MAX_PACKAGE_LENGTH = 255
    private const val MAX_DATA_URI_LENGTH = 4_096
    private const val MAX_CATEGORIES = 3
    private const val MAX_EXTRAS = 16
    private const val MAX_EXTRA_KEY = 80
    private const val MAX_EXTRA_TEXT = 20_000
    private const val MAX_EXTRA_ARRAY = 20
    private const val MAX_EXTRA_ARRAY_TEXT = 500

    private val PACKAGE_PATTERN = Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+$")
    private val EXTRA_KEY_PATTERN = Regex("^[A-Za-z0-9_.]+$")
    private val CUSTOM_SCHEME_PATTERN = Regex("^[a-z][a-z0-9+.-]{1,30}$")

    /**
     * Custom schemes are how app-specific deep links work, but a few schemes
     * grant local file access or can retarget an arbitrary component.
     */
    private val DENIED_SCHEMES =
      setOf("file", "content", "javascript", "data", "intent", "android-app")

    private val ALLOWED_ACTIONS =
      setOf(
        Intent.ACTION_MAIN,
        Intent.ACTION_VIEW,
        Intent.ACTION_SEND,
        Intent.ACTION_SENDTO,
        Intent.ACTION_DIAL,
        Intent.ACTION_INSERT,
        "android.intent.action.CREATE_NOTE",
      )

    private val ALLOWED_CATEGORIES =
      setOf(Intent.CATEGORY_DEFAULT, Intent.CATEGORY_LAUNCHER, Intent.CATEGORY_BROWSABLE)

    private val ALLOWED_MIME_TYPES =
      setOf("text/plain", "message/rfc822", "vnd.android.cursor.item/event")
  }
}
