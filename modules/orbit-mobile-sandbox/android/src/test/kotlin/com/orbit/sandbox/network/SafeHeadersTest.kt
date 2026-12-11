package com.orbit.sandbox.network

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class SafeHeadersTest {
  @Test
  fun `credential headers are denied`() {
    val filtered = SafeHeaders.filter(
      linkedMapOf(
        "Authorization" to "Bearer token",
        "Cookie" to "session=abc",
        "Proxy-Authorization" to "Basic dXNlcjpwYXNz",
      ),
    )

    assertEquals(
      listOf("authorization", "cookie", "proxy-authorization"),
      filtered.denied,
    )
    assertTrue(filtered.forwarded.isEmpty())
  }

  @Test
  fun `only the fixed safe set is forwarded`() {
    val filtered = SafeHeaders.filter(
      linkedMapOf(
        "Accept" to "application/json",
        "Accept-Language" to "en",
        "Content-Type" to "application/json",
        "Host" to "evil.example.com",
        "User-Agent" to "plugin",
        "X-Custom" to "value",
      ),
    )

    assertEquals(
      linkedMapOf(
        "accept" to "application/json",
        "accept-language" to "en",
        "content-type" to "application/json",
      ),
      filtered.forwarded,
    )
    assertTrue(filtered.denied.isEmpty())
  }

  @Test
  fun `header names are case insensitive`() {
    val filtered = SafeHeaders.filter(linkedMapOf("ACCEPT" to "text/plain"))
    assertEquals(linkedMapOf("accept" to "text/plain"), filtered.forwarded)
  }

  @Test
  fun `duplicate names are joined`() {
    val filtered = SafeHeaders.filter(linkedMapOf("Accept" to "a", "accept" to "b"))
    assertEquals("a, b", filtered.forwarded["accept"])
  }

  @Test
  fun `header injection is denied`() {
    for (value in listOf("text/plain\r\nX-Evil: 1", "text/plain\nX-Evil: 1", "text/plain\u0000")) {
      val filtered = SafeHeaders.filter(linkedMapOf("Accept" to value))
      assertEquals(listOf("accept"), filtered.denied)
      assertTrue(filtered.forwarded.isEmpty())
    }
  }
}
