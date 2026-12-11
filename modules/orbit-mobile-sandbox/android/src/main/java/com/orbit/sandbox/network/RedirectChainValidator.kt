package com.orbit.sandbox.network

import java.net.URI
import java.util.Locale

/** Redirect limits Rust returned for one fetch, enforced again per hop. */
data class RedirectPolicy(
  val maxRedirects: Int,
  val maxUrlBytes: Int,
) {
  init {
    require(maxRedirects >= 0) { "maxRedirects must not be negative" }
    require(maxUrlBytes > 0) { "maxUrlBytes must be positive" }
  }
}

/** Outcome of validating one redirect target. */
sealed interface RedirectDecision {
  data class Follow(val url: String) : RedirectDecision
  data class Deny(val code: String, val message: String) : RedirectDecision
}

/**
 * Stateful validator for one manual redirect chain.
 *
 * Every hop must stay on HTTPS, carry no userinfo, fit the URL byte budget and
 * not revisit an earlier URL. Host changes are deliberately allowed here: the
 * caller re-authorizes the new URL through Rust, which checks the policy and
 * the plugin allowlist again before any connection is opened.
 */
class RedirectChainValidator(private val policy: RedirectPolicy) {
  private var followed = 0
  private val visited = LinkedHashSet<String>()

  fun validate(currentUrl: String, location: String?): RedirectDecision {
    if (followed >= policy.maxRedirects) {
      return RedirectDecision.Deny(
        "redirect_limit_exceeded",
        "The redirect limit of ${policy.maxRedirects} hops was reached.",
      )
    }

    if (location.isNullOrBlank()) {
      return RedirectDecision.Deny(
        "redirect_invalid",
        "A redirect response must carry a Location header.",
      )
    }

    if (location.any { it == '\r' || it == '\n' || it.isISOControl() }) {
      return RedirectDecision.Deny(
        "invalid_url",
        "The redirect target contains control characters.",
      )
    }

    val base = try {
      URI(currentUrl)
    } catch (_: Exception) {
      return RedirectDecision.Deny("invalid_url", "The current URL cannot be parsed.")
    }

    val target = try {
      base.resolve(location)
    } catch (_: Exception) {
      return RedirectDecision.Deny("invalid_url", "The redirect target cannot be parsed.")
    }

    if (!"https".equals(target.scheme, ignoreCase = true)) {
      return RedirectDecision.Deny(
        "scheme_not_allowed",
        "Redirect targets must use HTTPS.",
      )
    }

    if (target.userInfo != null) {
      return RedirectDecision.Deny(
        "userinfo_not_allowed",
        "Redirect targets must not contain credentials or userinfo.",
      )
    }

    val authority = target.rawAuthority
    if (authority.isNullOrEmpty() || authority.startsWith(":")) {
      return RedirectDecision.Deny("invalid_url", "The redirect target has no host.")
    }

    // Rebuild the URL the way Rust will see it: lowercase authority, raw path
    // and query preserved, fragment dropped (it is never sent).
    val normalized = buildString {
      append("https://")
      append(authority.lowercase(Locale.ROOT))
      append(target.rawPath.orEmpty())
      target.rawQuery?.let { query ->
        append('?')
        append(query)
      }
    }

    if (normalized.toByteArray(Charsets.UTF_8).size > policy.maxUrlBytes) {
      return RedirectDecision.Deny(
        "url_too_long",
        "The redirect target exceeds ${policy.maxUrlBytes} bytes.",
      )
    }

    if (visited.isEmpty()) {
      visited += currentUrl
    }

    if (!visited.add(normalized)) {
      return RedirectDecision.Deny(
        "redirect_loop",
        "The redirect chain revisited $normalized.",
      )
    }

    followed += 1
    return RedirectDecision.Follow(normalized)
  }
}
