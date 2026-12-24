package com.loroai.app.root

import com.loroai.app.data.Lang
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.MascotMotion
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
  @Test
  fun aPathBecomesAPlace() {
    assertEquals(AppLink.Document("dc3a61f6-1a2d"), AppLink.of("/documents/dc3a61f6-1a2d"))
    assertEquals(AppLink.Document("dc3a61f6-1a2d"), AppLink.of("/documents/dc3a61f6-1a2d?from=push"))
    assertEquals(AppLink.Documents, AppLink.of("/documents"))
    assertEquals(AppLink.Web("/admin/help"), AppLink.of("/admin/help"))
    assertEquals(AppLink.Web("/projects"), AppLink.of("projects"))
    // Too short to be a document id: shown as the web page it names.
    assertEquals(AppLink.Web("/documents/new"), AppLink.of("/documents/new"))
  }

  @Test
  fun onlyLorosOwnLinksOpenThings() {
    assertEquals("/documents/abc12345", AppLink.pathOf("loroai", "open", "/documents/abc12345"))
    assertEquals("/", AppLink.pathOf("loroai", "open", ""))
    assertNull(AppLink.pathOf("https", "open", "/documents/abc12345"))
    assertNull(AppLink.pathOf("loroai", "other", "/x"))
  }

  @Test
  fun loroMovesTheSameWayEveryTime() {
    // The same numbers as the iPhone app: a moment can be drawn again exactly.
    val a = MascotMotion.pose(LoroMood.Idle, 1.0)
    assertEquals(a, MascotMotion.pose(LoroMood.Idle, 1.0))
    assertFalse(a.beakOpen)
    assertEquals(0.0, MascotMotion.bump(2.0, 0.6, 0.16), 0.0)
    assertEquals(1.0, MascotMotion.bump(0.6, 0.6, 0.16), 1e-9)
    // He hops when celebrating and stays on the ground when listening.
    assertTrue((0..40).any { MascotMotion.pose(LoroMood.Celebrating, it / 20.0).lift > 0.03 })
    assertTrue((0..40).all { MascotMotion.pose(LoroMood.Listening, it / 20.0).lift == 0.0 })
    // His beak only opens while he talks loudly enough.
    assertTrue((0..200).any { MascotMotion.pose(LoroMood.Talking(0.8), it / 100.0).beakOpen })
    assertTrue((0..200).none { MascotMotion.pose(LoroMood.Talking(0.1), it / 100.0).beakOpen })
    assertEquals("es", Lang.ES.raw)
  }
}
