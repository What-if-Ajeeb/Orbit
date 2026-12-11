package com.orbit.sandbox.network

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AddressClassifierTest {
  private val classifier = AddressClassifier()

  @Test
  fun `ipv4 special ranges are classified and blocked`() {
    assertEquals(AddressClass.UNSPECIFIED, classifier.classify("0.0.0.0"))
    assertEquals(AddressClass.PRIVATE, classifier.classify("10.1.2.3"))
    assertEquals(AddressClass.PRIVATE, classifier.classify("172.16.5.4"))
    assertEquals(AddressClass.PRIVATE, classifier.classify("192.168.1.1"))
    assertEquals(AddressClass.LOOPBACK, classifier.classify("127.0.0.1"))
    assertEquals(AddressClass.LINK_LOCAL, classifier.classify("169.254.169.254"))
    assertEquals(AddressClass.SHARED, classifier.classify("100.64.0.1"))
    assertEquals(AddressClass.RESERVED, classifier.classify("192.0.2.1"))
    assertEquals(AddressClass.RESERVED, classifier.classify("198.51.100.1"))
    assertEquals(AddressClass.RESERVED, classifier.classify("203.0.113.1"))
    assertEquals(AddressClass.MULTICAST, classifier.classify("224.0.0.1"))
    assertEquals(AddressClass.RESERVED, classifier.classify("255.255.255.255"))

    for (address in listOf(
      "0.0.0.0",
      "10.1.2.3",
      "172.16.5.4",
      "192.168.1.1",
      "127.0.0.1",
      "169.254.169.254",
      "100.64.0.1",
      "192.0.2.1",
      "224.0.0.1",
      "255.255.255.255",
    )) {
      assertTrue(classifier.isBlocked(address), "$address must be blocked")
    }
  }

  @Test
  fun `public ipv4 addresses are allowed`() {
    for (address in listOf("8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1")) {
      assertEquals(AddressClass.PUBLIC, classifier.classify(address), address)
      assertFalse(classifier.isBlocked(address), address)
    }
  }

  @Test
  fun `ipv6 special ranges are classified and blocked`() {
    assertEquals(AddressClass.UNSPECIFIED, classifier.classify("::"))
    assertEquals(AddressClass.LOOPBACK, classifier.classify("::1"))
    assertEquals(AddressClass.UNIQUE_LOCAL, classifier.classify("fc00::1"))
    assertEquals(AddressClass.LINK_LOCAL, classifier.classify("fe80::1"))
    assertEquals(AddressClass.MULTICAST, classifier.classify("ff02::1"))
    assertEquals(AddressClass.RESERVED, classifier.classify("2001::1"))

    assertEquals(AddressClass.PUBLIC, classifier.classify("2606:4700:4700::1111"))
    assertEquals(AddressClass.PUBLIC, classifier.classify("2001:4860:4860::8888"))
  }

  @Test
  fun `embedded ipv4 forms inherit the ipv4 blocklist`() {
    for (address in listOf(
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "64:ff9b::7f00:1",
      "2002:7f00:1::",
    )) {
      assertTrue(classifier.isBlocked(address), "$address must be blocked")
    }

    assertFalse(classifier.isBlocked("::ffff:8.8.8.8"))
    assertFalse(classifier.isBlocked("64:ff9b::808:808"))
    assertFalse(classifier.isBlocked("2002:808:808::"))
  }

  @Test
  fun `non-literals are invalid and never resolved`() {
    for (value in listOf(
      "example.com",
      "localhost",
      "10.0.0.1/8",
      "10.0.0.1:443",
      "[::1]",
      "fe80::1%eth0",
      "",
      " 8.8.8.8",
      "8.8.8.8 ",
      "0x7f.0.0.1",
    )) {
      assertEquals(AddressClass.INVALID, classifier.classify(value), value)
      assertTrue(classifier.isBlocked(value), value)
    }
  }
}
