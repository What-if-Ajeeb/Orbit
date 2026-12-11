package com.orbit.sandbox.network

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.Locale

/** Raised as soon as a body would grow past the hard byte cap. */
class BodyTooLargeException(val limit: Long) :
  IOException("The body exceeds the $limit byte limit.")

/**
 * Reads a response body with a hard byte cap and strict text decoding.
 *
 * The cap is checked on every chunk before anything is appended, so a body
 * that lies about (or omits) Content-Length is still aborted at the limit.
 */
object CappedBodyReader {
  private const val CHUNK_BYTES = 8 * 1024

  fun readBytes(input: InputStream, maxBytes: Long): ByteArray {
    require(maxBytes >= 0) { "maxBytes must not be negative" }

    val output = ByteArrayOutputStream()
    val buffer = ByteArray(CHUNK_BYTES)
    var total = 0L

    while (true) {
      val read = input.read(buffer)
      if (read < 0) break
      if (read == 0) continue
      total += read
      if (total > maxBytes) throw BodyTooLargeException(maxBytes)
      output.write(buffer, 0, read)
    }

    return output.toByteArray()
  }

  /** Strict UTF-8 (or [charset]) decoding: malformed text fails closed. */
  fun decodeText(bytes: ByteArray, charset: Charset = Charsets.UTF_8): String =
    try {
      charset.newDecoder()
        .onMalformedInput(CodingErrorAction.REPORT)
        .onUnmappableCharacter(CodingErrorAction.REPORT)
        .decode(ByteBuffer.wrap(bytes))
        .toString()
    } catch (error: CharacterCodingException) {
      throw IOException("The body is not valid ${charset.name()} text.", error)
    }

  fun readText(
    input: InputStream,
    maxBytes: Long,
    charset: Charset = Charsets.UTF_8,
  ): String = decodeText(readBytes(input, maxBytes), charset)
}

/**
 * The bare lowercase media type of a Content-Type header, or null when the
 * header is missing or malformed. Parameters such as `charset` are dropped.
 */
fun mediaTypeOf(headerValue: String?): String? {
  val value = headerValue?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT)
    ?: return null
  if (value.isEmpty()) return null
  if (value.any { it.isWhitespace() || it.isISOControl() }) return null

  val slash = value.indexOf('/')
  if (slash <= 0 || slash == value.length - 1) return null
  if (value.indexOf('/', slash + 1) != -1) return null

  return value
}

/**
 * True only when the response media type exactly matches an entry Rust
 * allowed. Wildcards in the response never match, and a missing Content-Type
 * is denied.
 */
fun isAllowedContentType(headerValue: String?, allowed: Collection<String>): Boolean {
  val type = mediaTypeOf(headerValue) ?: return false
  return allowed.any { entry -> entry.equals(type, ignoreCase = true) }
}
