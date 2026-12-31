package com.loroai.app.kit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What a web page asks for when it opens a file chooser: the camera or the gallery. */
class WebFilesTest {
  @Test
  fun thePageGetsTheCameraOnlyWhenItAsksForANewPhoto() {
    // The estimator's "Tomar una foto": accept="image/*" capture="environment".
    assertTrue(WebFiles.camera(capture = true, accept = listOf("image/*")))
    assertTrue(WebFiles.camera(capture = true, accept = listOf("image/jpeg", "image/png")))
    assertTrue(WebFiles.camera(capture = true, accept = listOf(".jpg", ".png")))
    assertTrue(WebFiles.camera(capture = true, accept = emptyList()))
    assertTrue(WebFiles.camera(capture = true, accept = listOf("")))
    // The gallery button (several photos at once) and the logo have no capture.
    assertFalse(WebFiles.camera(capture = false, accept = listOf("image/*")))
    assertFalse(WebFiles.camera(capture = false, accept = emptyList()))
    // Capture on something that isn't a picture is not a photo.
    assertFalse(WebFiles.camera(capture = true, accept = listOf("application/pdf")))
    assertFalse(WebFiles.camera(capture = true, accept = listOf("audio/*")))
  }

  @Test
  fun theGalleryShowsThePagesFirstKindOfFile() {
    assertEquals("image/*", WebFiles.pickerType(listOf("image/*")))
    assertEquals("image/png", WebFiles.pickerType(listOf("", "image/png", "image/jpeg")))
    assertEquals("*/*", WebFiles.pickerType(emptyList()))
    assertEquals("*/*", WebFiles.pickerType(listOf(".pdf")))
  }

  @Test
  fun aPhotoTakenForAPageIsKeptForADay() {
    val now = 1_800_000_000_000L
    val name = WebFiles.photoName(now)
    assertEquals("foto-1800000000000.jpg", name)
    assertTrue(WebFiles.isPhoto(name))
    assertFalse(WebFiles.stale(name, now - 60_000, now))
    assertTrue(WebFiles.stale(name, now - 25L * 60 * 60 * 1000, now))
    // A PDF kept in the same folder for sharing is never one of these.
    assertFalse(WebFiles.isPhoto("F-0042.pdf"))
    assertFalse(WebFiles.stale("F-0042.pdf", 0, now))
  }
}
