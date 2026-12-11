package com.orbit.sandbox.network

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class RedirectChainValidatorTest {
  private fun validator(maxRedirects: Int = 5, maxUrlBytes: Int = 2_048) =
    RedirectChainValidator(RedirectPolicy(maxRedirects, maxUrlBytes))

  private fun denied(decision: RedirectDecision): RedirectDecision.Deny =
    assertIs<RedirectDecision.Deny>(decision)

  @Test
  fun `relative and absolute https targets are followed`() {
    val chain = validator()
    assertEquals(
      RedirectDecision.Follow("https://api.example.com/next"),
      chain.validate("https://api.example.com/start", "/next"),
    )
    assertEquals(
      RedirectDecision.Follow("https://other.example.com/x"),
      chain.validate("https://api.example.com/next", "https://other.example.com/x"),
    )
  }

  @Test
  fun `scheme-relative target keeps https`() {
    val chain = validator()
    assertEquals(
      RedirectDecision.Follow("https://cdn.example.com/asset"),
      chain.validate("https://api.example.com/start", "//cdn.example.com/asset"),
    )
  }

  @Test
  fun `fragments are dropped`() {
    val chain = validator()
    assertEquals(
      RedirectDecision.Follow("https://api.example.com/next?q=1"),
      chain.validate("https://api.example.com/start", "/next?q=1#section"),
    )
  }

  @Test
  fun `cleartext and non-http schemes are denied`() {
    for (location in listOf(
      "http://api.example.com/x",
      "javascript:alert(1)",
      "data:text/plain,hello",
      "file:///etc/passwd",
      "ftp://api.example.com/x",
    )) {
      val decision = denied(validator().validate("https://api.example.com/start", location))
      assertEquals("scheme_not_allowed", decision.code, location)
    }
  }

  @Test
  fun `userinfo is denied`() {
    val decision = denied(
      validator().validate("https://api.example.com/start", "https://user:pass@api.example.com/x"),
    )
    assertEquals("userinfo_not_allowed", decision.code)
  }

  @Test
  fun `missing location is denied`() {
    for (location in listOf(null, "", "   ")) {
      val decision = denied(validator().validate("https://api.example.com/start", location))
      assertEquals("redirect_invalid", decision.code)
    }
  }

  @Test
  fun `control characters are denied`() {
    val decision = denied(
      validator().validate("https://api.example.com/start", "/next\r\nX-Injected: 1"),
    )
    assertEquals("invalid_url", decision.code)
  }

  @Test
  fun `malformed target is denied`() {
    val decision = denied(
      validator().validate("https://api.example.com/start", "https://exa mple.com/x"),
    )
    assertEquals("invalid_url", decision.code)
  }

  @Test
  fun `redirect budget is enforced`() {
    val chain = validator(maxRedirects = 2)
    assertIs<RedirectDecision.Follow>(chain.validate("https://a.example.com/1", "/2"))
    assertIs<RedirectDecision.Follow>(chain.validate("https://a.example.com/2", "/3"))
    val decision = denied(chain.validate("https://a.example.com/3", "/4"))
    assertEquals("redirect_limit_exceeded", decision.code)
  }

  @Test
  fun `loops are denied`() {
    val chain = validator()
    assertIs<RedirectDecision.Follow>(chain.validate("https://a.example.com/1", "/2"))
    val decision = denied(chain.validate("https://a.example.com/2", "/2"))
    assertEquals("redirect_loop", decision.code)
  }

  @Test
  fun `url byte budget is enforced`() {
    val chain = validator(maxUrlBytes = 32)
    val decision = denied(chain.validate("https://a.example.com/1", "/a-long-path-over-the-limit"))
    assertEquals("url_too_long", decision.code)
  }
}
