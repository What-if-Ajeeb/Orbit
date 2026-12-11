package com.orbit.sandbox.network

import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CappedBodyReaderTest {
  /** Returns at most [chunk] bytes per read so the cap crosses chunk boundaries. */
  private class TrickleInputStream(
    private val bytes: ByteArray,
    private val chunk: Int,
  ) : InputStream() {
    private var offset = 0

    override fun read(): Int =
      if (offset < bytes.size) bytes[offset++].toInt() and 0xff else -1

    override fun read(buffer: ByteArray, start: Int, length: Int): Int {
      if (offset >= bytes.size) return -1
      val count = minOf(chunk, length, bytes.size - offset)
      bytes.copyInto(buffer, start, offset, offset + count)
      offset += count
      return count
    }
  }

  @Test
  fun `reads text below the cap`() {
    val text = CappedBodyReader.readText(ByteArrayInputStream("hello".toByteArray()), 10)
    assertEquals("hello", text)
  }

  @Test
  fun `exact cap is allowed`() {
    val bytes = "1234567890".toByteArray()
    assertEquals(10, CappedBodyReader.readBytes(ByteArrayInputStream(bytes), 10).size)
  }

  @Test
  fun `one byte over the cap aborts`() {
    val error = assertFailsWith<BodyTooLargeException> {
      CappedBodyReader.readBytes(ByteArrayInputStream("12345678901".toByteArray()), 10)
    }
    assertEquals(10L, error.limit)
  }

  @Test
  fun `cap is enforced across chunk boundaries`() {
    val bytes = ByteArray(100) { it.toByte() }
    val error = assertFailsWith<BodyTooLargeException> {
      CappedBodyReader.readBytes(TrickleInputStream(bytes, chunk = 7), 50)
    }
    assertEquals(50L, error.limit)
  }

  @Test
  fun `empty body reads as empty text`() {
    assertEquals("", CappedBodyReader.readText(ByteArrayInputStream(ByteArray(0)), 10))
  }

  @Test
  fun `invalid utf-8 fails closed`() {
    assertFailsWith<IOException> {
      CappedBodyReader.decodeText(byteArrayOf(0xC3.toByte(), 0x28))
    }
  }

  @Test
  fun `multibyte text is decoded`() {
    val text = "héllo ☃"
    assertEquals(
      text,
      CappedBodyReader.readText(ByteArrayInputStream(text.toByteArray()), 64),
    )
  }

  @Test
  fun `media types are normalized`() {
    assertEquals("application/json", mediaTypeOf("Application/JSON; charset=utf-8"))
    assertEquals("text/plain", mediaTypeOf("text/plain"))
    assertEquals(null, mediaTypeOf(null))
    assertEquals(null, mediaTypeOf(""))
    assertEquals(null, mediaTypeOf("not-a-type"))
  }

  @Test
  fun `content type allowlist is exact`() {
    val allowed = setOf("text/plain", "application/json")
    assertTrue(isAllowedContentType("text/plain; charset=utf-8", allowed))
    assertTrue(isAllowedContentType("APPLICATION/JSON", allowed))
    assertFalse(isAllowedContentType("text/html", allowed))
    assertFalse(isAllowedContentType("text/*", allowed))
    assertFalse(isAllowedContentType(null, allowed))
  }
}
