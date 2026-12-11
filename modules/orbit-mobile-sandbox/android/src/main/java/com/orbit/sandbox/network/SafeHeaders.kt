package com.orbit.sandbox.network

import java.util.Locale

/** Result of filtering plugin-supplied request headers. */
data class SafeHeaderFilter(
  /** Headers that may be copied onto the mediated request, lowercase names. */
  val forwarded: Map<String, String>,
  /** Headers that were refused; a non-empty list fails the fetch. */
  val denied: List<String>,
)

/**
 * Fixed header policy for a mediated fetch.
 *
 * The plugin cannot influence the request beyond this small allowlist. In
 * particular `Authorization`, `Cookie` and `Proxy-Authorization` are always
 * denied: credentials are a host concern and are never read from a plugin.
 */
object SafeHeaders {
  /** The only headers a mediated fetch forwards from the plugin. */
  val FORWARDED: Set<String> = linkedSetOf(
    "accept",
    "accept-language",
    "content-type",
  )

  /** Headers that are always denied, whatever the request contains. */
  val DENIED: Set<String> = linkedSetOf(
    "authorization",
    "cookie",
    "proxy-authorization",
  )

  fun filter(headers: Map<String, String>): SafeHeaderFilter {
    val denied = mutableListOf<String>()
    val forwarded = linkedMapOf<String, String>()

    for ((rawName, value) in headers) {
      val name = rawName.trim().lowercase(Locale.ROOT)

      if (name.isEmpty()) {
        denied += rawName
        continue
      }

      if (name in DENIED) {
        denied += name
        continue
      }

      if (name !in FORWARDED) {
        // Everything else (Host, Content-Length, Transfer-Encoding, ...) is
        // controlled by OkHttp, never by the plugin.
        continue
      }

      if (value.any { it == '\r' || it == '\n' || (it.isISOControl() && it != '\t') }) {
        denied += name
        continue
      }

      forwarded[name] = forwarded[name]?.let { existing ->
        "$existing, $value"
      } ?: value
    }

    return SafeHeaderFilter(forwarded, denied)
  }
}
