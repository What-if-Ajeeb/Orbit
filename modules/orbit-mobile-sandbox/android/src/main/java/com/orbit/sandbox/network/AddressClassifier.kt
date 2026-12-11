package com.orbit.sandbox.network

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress

/**
 * Coarse classification of one literal IP address.
 *
 * [PUBLIC] is the only class a mediated fetch may connect to. The Rust core
 * owns the authoritative SSRF decision; this classifier is Kotlin-side defense
 * in depth that refuses to hand a blocked address to OkHttp even if a Rust
 * allow came back wrong.
 */
enum class AddressClass {
  PUBLIC,
  UNSPECIFIED,
  LOOPBACK,
  PRIVATE,
  LINK_LOCAL,
  SHARED,
  MULTICAST,
  RESERVED,
  UNIQUE_LOCAL,
  INVALID;

  val isBlocked: Boolean
    get() = this != AddressClass.PUBLIC
}

/**
 * Pure Kotlin address classifier. Every method is offline: [classify] on a
 * string only accepts literal IPv4/IPv6 text and never asks a name service.
 */
class AddressClassifier {
  fun classify(literal: String): AddressClass {
    val address = parseLiteral(literal) ?: return AddressClass.INVALID
    return classify(address)
  }

  fun classify(address: InetAddress): AddressClass = when (address) {
    is Inet4Address -> classifyIpv4(address.address)
    is Inet6Address -> classifyIpv6(address.address)
    else -> AddressClass.INVALID
  }

  fun isBlocked(literal: String): Boolean = classify(literal).isBlocked

  /**
   * Parses a literal address without any name service. Hostnames, CIDR
   * notation, ports, brackets, padding and zone ids all return null.
   */
  fun parseLiteral(value: String): InetAddress? {
    if (value.isEmpty() || value.length > MAX_LITERAL_LENGTH) return null

    if (IPV4_LITERAL.matches(value)) {
      val parts = value.split('.')
      val octets = ByteArray(parts.size)
      for ((index, part) in parts.withIndex()) {
        val number = part.toIntOrNull() ?: return null
        if (number > 255) return null
        octets[index] = number.toByte()
      }
      return InetAddress.getByAddress(octets)
    }

    // A colon means an IPv6 literal; the JDK parser never performs a name
    // lookup for those, so this cannot trigger DNS either.
    if (value.contains(':') && IPV6_LITERAL.matches(value)) {
      return try {
        InetAddress.getByName(value)
      } catch (_: Exception) {
        null
      }
    }

    return null
  }

  /** Same blocked IPv4 ranges as the Rust core's `BLOCKED_IPV4_BLOCKS`. */
  private fun classifyIpv4(bytes: ByteArray): AddressClass {
    val address = ipv4Value(bytes)
    return when {
      inBlock(address, 0, 0, 0, 0, 8) -> AddressClass.UNSPECIFIED
      inBlock(address, 10, 0, 0, 0, 8) -> AddressClass.PRIVATE
      inBlock(address, 100, 64, 0, 0, 10) -> AddressClass.SHARED
      inBlock(address, 127, 0, 0, 0, 8) -> AddressClass.LOOPBACK
      inBlock(address, 169, 254, 0, 0, 16) -> AddressClass.LINK_LOCAL
      inBlock(address, 172, 16, 0, 0, 12) -> AddressClass.PRIVATE
      inBlock(address, 192, 0, 0, 0, 24) -> AddressClass.RESERVED
      inBlock(address, 192, 0, 2, 0, 24) -> AddressClass.RESERVED
      inBlock(address, 192, 168, 0, 0, 16) -> AddressClass.PRIVATE
      inBlock(address, 198, 18, 0, 0, 15) -> AddressClass.RESERVED
      inBlock(address, 198, 51, 100, 0, 24) -> AddressClass.RESERVED
      inBlock(address, 203, 0, 113, 0, 24) -> AddressClass.RESERVED
      inBlock(address, 224, 0, 0, 0, 4) -> AddressClass.MULTICAST
      inBlock(address, 240, 0, 0, 0, 4) -> AddressClass.RESERVED
      else -> AddressClass.PUBLIC
    }
  }

  /** Same special IPv6 forms as the Rust core, including embedded IPv4. */
  private fun classifyIpv6(bytes: ByteArray): AddressClass {
    val groups = IntArray(8) { index ->
      ((bytes[index * 2].toInt() and 0xff) shl 8) or
        (bytes[index * 2 + 1].toInt() and 0xff)
    }
    fun zeroPrefix(count: Int): Boolean =
      (0 until count).all { index -> groups[index] == 0 }

    if (zeroPrefix(8)) return AddressClass.UNSPECIFIED
    if (zeroPrefix(7) && groups[7] == 1) return AddressClass.LOOPBACK
    if ((groups[0] and 0xfe00) == 0xfc00) return AddressClass.UNIQUE_LOCAL
    if ((groups[0] and 0xffc0) == 0xfe80) return AddressClass.LINK_LOCAL
    if ((groups[0] and 0xff00) == 0xff00) return AddressClass.MULTICAST

    // 6to4 embeds the IPv4 destination in groups 1-2.
    if (groups[0] == 0x2002) {
      return embeddedIpv4Class(groups[1], groups[2])
    }

    // Teredo (2001::/32) tunnels over UDP and is never a fetch target.
    if (groups[0] == 0x2001 && groups[1] == 0) return AddressClass.RESERVED

    // IPv4-mapped, deprecated IPv4-compatible and NAT64 forms all carry an
    // IPv4 target that must be classified exactly like a plain IPv4 host.
    val mapped = zeroPrefix(5) && groups[5] == 0xffff
    val compatible = zeroPrefix(6) && (groups[6] != 0 || groups[7] > 1)
    val nat64 = groups[0] == 0x64 && groups[1] == 0xff9b &&
      (2..5).all { index -> groups[index] == 0 }

    if (mapped || compatible || nat64) {
      val embedded = embeddedIpv4Class(groups[6], groups[7])
      if (embedded.isBlocked) return embedded
    }

    return AddressClass.PUBLIC
  }

  private fun embeddedIpv4Class(high: Int, low: Int): AddressClass =
    classifyIpv4(
      byteArrayOf(
        ((high ushr 8) and 0xff).toByte(),
        (high and 0xff).toByte(),
        ((low ushr 8) and 0xff).toByte(),
        (low and 0xff).toByte(),
      ),
    )

  private fun ipv4Value(bytes: ByteArray): Long {
    var value = 0L
    for (index in 0 until 4) {
      value = (value shl 8) or (bytes[index].toLong() and 0xff)
    }
    return value
  }

  private fun inBlock(
    address: Long,
    a: Int,
    b: Int,
    c: Int,
    d: Int,
    prefix: Int,
  ): Boolean {
    val network = (a.toLong() shl 24) or (b.toLong() shl 16) or
      (c.toLong() shl 8) or d.toLong()
    val mask = if (prefix == 0) 0L else (0xffffffffL shl (32 - prefix)) and 0xffffffffL
    return (address and mask) == (network and mask)
  }

  private companion object {
    const val MAX_LITERAL_LENGTH = 45
    val IPV4_LITERAL = Regex("^[0-9]{1,3}(\\.[0-9]{1,3}){3}$")
    val IPV6_LITERAL = Regex("^[0-9a-fA-F:.]+$")
  }
}
