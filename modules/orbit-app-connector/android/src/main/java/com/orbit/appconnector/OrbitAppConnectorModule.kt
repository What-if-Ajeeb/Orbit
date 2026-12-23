package com.orbit.appconnector

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Expo Modules bridge for installed-app discovery and intent routing.
 *
 * All PackageManager work runs on one background executor: enumerating apps,
 * probing receivers and drawing icons never blocks the UI thread. The bridge
 * itself makes no policy decision; the TypeScript registry owns the allowlist,
 * capability grants and confirmation gate, and this module only validates the
 * bounded intent spec it is given.
 */
class OrbitAppConnectorModule : Module() {
  private val executor =
    Executors.newSingleThreadExecutor { runnable ->
      Thread(runnable, "OrbitAppConnector").apply { isDaemon = true }
    }

  override fun definition() = ModuleDefinition {
    Name("OrbitAppConnector")

    AsyncFunction("listInstalledApps") { promise: Promise ->
      runAsync(promise) { context ->
        val discovery = AppDiscovery(context)
        val apps = JSONArray()
        for (app in discovery.listLaunchableApps()) {
          apps.put(discovery.toJson(app))
        }
        okEnvelope(JSONObject().put("apps", apps))
      }
    }

    AsyncFunction("resolveIntent") { spec: String, promise: Promise ->
      runAsync(promise) { context -> IntentRouting(context).resolve(spec) }
    }

    AsyncFunction("sendIntent") { spec: String, promise: Promise ->
      runAsync(promise) { context -> IntentRouting(context).send(spec) }
    }

    AsyncFunction("isAccessibilityFallbackAvailable") { promise: Promise ->
      runAsync(promise) { context ->
        okEnvelope(
          JSONObject().put(
            "available",
            IntentRouting(context).accessibilityFallbackAvailable(),
          ),
        )
      }
    }

    AsyncFunction("openAccessibilitySettings") { promise: Promise ->
      runAsync(promise) { context ->
        okEnvelope(
          JSONObject().put(
            "opened",
            IntentRouting(context).openAccessibilitySettings(),
          ),
        )
      }
    }

    OnDestroy {
      executor.shutdownNow()
    }
  }

  private fun runAsync(promise: Promise, block: (Context) -> String) {
    val context = appContext.reactContext?.applicationContext

    if (context == null) {
      promise.resolve(
        errorEnvelope("native_context_missing", "No Android context is available."),
      )
      return
    }

    try {
      executor.execute {
        val response =
          try {
            block(context)
          } catch (error: Throwable) {
            errorEnvelope(
              "native_failure",
              error.message ?: "The Android app connector failed.",
            )
          }
        promise.resolve(response)
      }
    } catch (_: RejectedExecutionException) {
      promise.resolve(
        errorEnvelope("native_shutdown", "The Android app connector is shutting down."),
      )
    }
  }
}
