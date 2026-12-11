package com.orbit.sandbox.network

import java.io.IOException
import java.net.InetAddress
import java.net.Proxy
import java.util.concurrent.TimeUnit
import okhttp3.Authenticator
import okhttp3.ConnectionPool
import okhttp3.ConnectionSpec
import okhttp3.CookieJar
import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/**
 * A denial raised while enforcing a mediated fetch: either Rust refused a hop
 * or a resolved address, or the Kotlin boundary refused to hand something to
 * OkHttp. [code] uses the same snake_case style as the Rust reason codes.
 */
class NetworkDenied(
  val code: String,
  message: String,
  val url: String? = null,
) : IOException(message)

/** Limits Rust returned for this fetch. */
data class NetworkPolicy(
  val maxRedirects: Int,
  val maxResponseBytes: Long,
  val timeoutMs: Long,
  val maxUrlBytes: Int,
  val allowedContentTypes: Set<String>,
)

/** One mediated request, after the plugin's safe headers were selected. */
data class NetworkRequest(
  val url: String,
  val method: String,
  val body: ByteArray?,
  val bodyHash: String?,
  val contentType: MediaType?,
  val headers: Map<String, String>,
)

/** The bounded result of one mediated fetch. */
data class NetworkResponse(
  val url: String,
  val status: Int,
  val headers: Map<String, List<String>>,
  val body: String,
  val bytesRead: Long,
  val redirects: Int,
)

/** One Rust authorization answer for a URL or a resolved address list. */
data class AuthorizedNetwork(
  val allowed: Boolean,
  val normalizedUrl: String,
  val reasonCode: String,
  val reason: String,
)

/**
 * Calls the Rust core. [resolvedAddresses] is non-null only from the Dns hook,
 * which runs after the URL itself was already authorized.
 */
fun interface NetworkAuthorizer {
  fun authorize(
    url: String,
    method: String,
    bodyHash: String?,
    resolvedAddresses: List<String>?,
  ): AuthorizedNetwork
}

/**
 * Mediated HTTPS fetch. Rust authorizes the URL, the approval and every
 * resolved address; this class only enforces what Rust allowed:
 *
 * - one OkHttp client per hop: no redirects (they are manual and re-authorized),
 *   no cookies, no cache, no proxy, MODERN_TLS only;
 * - a custom [Dns] that resolves once and returns only addresses Rust allowed;
 * - a manual redirect chain bounded by the Rust-provided hop limit;
 * - a Content-Type gate before the body is read and a hard byte cap while it
 *   is streamed.
 */
class MediatedNetworkFetch(private val authorizer: NetworkAuthorizer) {
  private val addressClassifier = AddressClassifier()

  fun execute(request: NetworkRequest, policy: NetworkPolicy): NetworkResponse {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(policy.timeoutMs)
    val redirects = RedirectChainValidator(
      RedirectPolicy(policy.maxRedirects, policy.maxUrlBytes),
    )
    var url = request.url
    var method = request.method
    var body = request.body
    var bodyHash = request.bodyHash
    var followed = 0

    while (true) {
      val hop = performHop(url, method, body, bodyHash, request, policy, deadline)
      val location = hop.redirectLocation
        ?: return NetworkResponse(
          url = hop.url,
          status = hop.status,
          headers = hop.headers,
          body = hop.body,
          bytesRead = hop.bytesRead,
          redirects = followed,
        )

      when (val decision = redirects.validate(hop.url, location)) {
        is RedirectDecision.Deny ->
          throw NetworkDenied(decision.code, decision.message, hop.url)

        is RedirectDecision.Follow -> {
          followed += 1
          // 301/302/303 turn a body-carrying request into a bodiless GET;
          // 307/308 keep method and body.
          if (hop.status == 301 || hop.status == 302 || hop.status == 303) {
            if (method != "GET" && method != "HEAD") {
              method = "GET"
              body = null
              bodyHash = null
            }
          }

          val authorized = authorizer.authorize(decision.url, method, bodyHash, null)
          if (!authorized.allowed) {
            throw NetworkDenied(authorized.reasonCode, authorized.reason, decision.url)
          }
          url = authorized.normalizedUrl
        }
      }
    }
  }

  private fun performHop(
    url: String,
    method: String,
    body: ByteArray?,
    bodyHash: String?,
    request: NetworkRequest,
    policy: NetworkPolicy,
    deadline: Long,
  ): Hop {
    val httpUrl = url.toHttpUrlOrNull()
      ?: throw NetworkDenied("invalid_url", "The authorized URL is not a valid HTTP URL.", url)

    if (!httpUrl.isHttps) {
      throw NetworkDenied(
        "scheme_not_allowed",
        "Only HTTPS requests are mediated; cleartext is refused.",
        url,
      )
    }

    val client = buildClient(
      policy = policy,
      dns = RustAuthorizedDns(url, method, bodyHash),
      deadline = deadline,
    )
    val builder = Request.Builder().url(httpUrl)
    for ((name, value) in request.headers) {
      builder.header(name, value)
    }
    builder.method(method, body?.toRequestBody(request.contentType))

    client.newCall(builder.build()).execute().use { response ->
      val location = response.header("Location")

      if (response.code in REDIRECT_CODES && location != null) {
        return Hop(
          url = response.request.url.toString(),
          status = response.code,
          headers = headersOf(response),
          body = "",
          bytesRead = 0,
          redirectLocation = location,
        )
      }

      // The Content-Type gate runs BEFORE a single body byte is read. HEAD,
      // 204 and 304 carry no body at all, so only their metadata is returned.
      val bodyless = method == "HEAD" || response.code == 204 || response.code == 304
      if (bodyless) {
        return Hop(
          url = response.request.url.toString(),
          status = response.code,
          headers = headersOf(response),
          body = "",
          bytesRead = 0,
          redirectLocation = null,
        )
      }

      val contentType = response.header("Content-Type")
      if (!isAllowedContentType(contentType, policy.allowedContentTypes)) {
        throw NetworkDenied(
          "content_type_not_allowed",
          "The response content type is not allowed: ${contentType ?: "<missing>"}",
          url,
        )
      }

      val declaredLength = response.header("Content-Length")?.toLongOrNull()
      if (declaredLength != null && declaredLength > policy.maxResponseBytes) {
        throw NetworkDenied(
          "response_too_large",
          "The response declares $declaredLength bytes; the limit is ${policy.maxResponseBytes}.",
          url,
        )
      }

      val stream = response.body?.byteStream()
        ?: throw NetworkDenied("request_failed", "The response has no body.", url)

      val bytes = try {
        CappedBodyReader.readBytes(stream, policy.maxResponseBytes)
      } catch (error: BodyTooLargeException) {
        throw NetworkDenied(
          "response_too_large",
          error.message ?: "The response exceeded the byte limit.",
          url,
        )
      }

      val text = try {
        CappedBodyReader.decodeText(bytes)
      } catch (error: IOException) {
        throw NetworkDenied(
          "invalid_encoding",
          error.message ?: "The response is not valid UTF-8 text.",
          url,
        )
      }

      return Hop(
        url = response.request.url.toString(),
        status = response.code,
        headers = headersOf(response),
        body = text,
        bytesRead = bytes.size.toLong(),
        redirectLocation = null,
      )
    }
  }

  /**
   * One client per hop. Everything is pinned: no redirects, no cookies, no
   * cache, no proxy (so Dns always sees the target host), no credentials, and
   * MODERN_TLS only. Timeouts come from the Rust limits and shrink with the
   * fetch's wall-clock deadline.
   */
  private fun buildClient(policy: NetworkPolicy, dns: Dns, deadline: Long): OkHttpClient {
    val remainingMs = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
    if (remainingMs <= 0) {
      throw NetworkDenied(
        "timeout",
        "The network fetch exceeded its ${policy.timeoutMs} ms budget.",
      )
    }
    val phaseMs = remainingMs.coerceAtMost(policy.timeoutMs).coerceAtLeast(1L)

    return OkHttpClient.Builder()
      .followRedirects(false)
      .followSslRedirects(false)
      .cookieJar(CookieJar.NO_COOKIES)
      .cache(null)
      .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
      .proxy(Proxy.NO_PROXY)
      .authenticator(Authenticator.NONE)
      .proxyAuthenticator(Authenticator.NONE)
      .retryOnConnectionFailure(false)
      .connectionPool(ConnectionPool(0, 1L, TimeUnit.SECONDS))
      .dns(dns)
      .callTimeout(remainingMs, TimeUnit.MILLISECONDS)
      .connectTimeout(phaseMs, TimeUnit.MILLISECONDS)
      .readTimeout(phaseMs, TimeUnit.MILLISECONDS)
      .writeTimeout(phaseMs, TimeUnit.MILLISECONDS)
      .build()
  }

  private fun headersOf(response: Response): Map<String, List<String>> {
    val headers = linkedMapOf<String, List<String>>()
    for (name in response.headers.names()) {
      headers[name] = response.headers.values(name)
    }
    return headers
  }

  /**
   * Resolves a host exactly once per hop, asks Rust to validate every address,
   * and only then lets OkHttp connect. Rust validates the list all-or-nothing,
   * so an allow returns the whole list unchanged, in resolver order.
   */
  private inner class RustAuthorizedDns(
    private val url: String,
    private val method: String,
    private val bodyHash: String?,
  ) : Dns {
    private val resolved = HashMap<String, List<InetAddress>>()

    override fun lookup(hostname: String): List<InetAddress> {
      synchronized(resolved) {
        resolved[hostname]?.let { return it }

        // The addresses are authorized against `url`, so the resolver must
        // only ever be asked for that URL's host.
        val expectedHost = url.toHttpUrlOrNull()?.host
          ?: throw NetworkDenied("invalid_url", "The authorized URL has no host.", url)
        if (!expectedHost.equals(hostname, ignoreCase = true)) {
          throw NetworkDenied(
            "resolved_address_mismatch",
            "The resolver was asked for a host the URL does not authorize: $hostname",
            url,
          )
        }

        val addresses = Dns.SYSTEM.lookup(hostname)
        if (addresses.isEmpty()) {
          throw NetworkDenied(
            "resolved_address_invalid",
            "The host did not resolve to any address.",
            url,
          )
        }

        val literals = addresses.map { address ->
          address.hostAddress
            ?: throw NetworkDenied(
              "resolved_address_invalid",
              "A resolved address has no literal form.",
              url,
            )
        }

        val authorized = authorizer.authorize(url, method, bodyHash, literals)
        if (!authorized.allowed) {
          throw NetworkDenied(authorized.reasonCode, authorized.reason, url)
        }

        // Defense in depth against a bad Rust allow: never connect to a range
        // the classifier knows is private, loopback, link-local or reserved.
        for ((index, address) in addresses.withIndex()) {
          if (addressClassifier.classify(address).isBlocked) {
            throw NetworkDenied(
              "resolved_address_not_allowed",
              "Resolved address is private, loopback, link-local or reserved: " +
                literals[index],
              url,
            )
          }
        }

        resolved[hostname] = addresses
        return addresses
      }
    }
  }

  private class Hop(
    val url: String,
    val status: Int,
    val headers: Map<String, List<String>>,
    val body: String,
    val bytesRead: Long,
    val redirectLocation: String?,
  )

  private companion object {
    val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)
  }
}
