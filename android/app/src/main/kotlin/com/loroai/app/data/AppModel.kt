package com.loroai.app.data

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

// Who is signed in and where the app should be: the one piece of state every screen shares.

/** A few small things kept between launches (the language picked before signing in, what was seen). */
interface Prefs {
  fun get(key: String): String?
  fun set(key: String, value: String?)
}

class MemoryPrefs : Prefs {
  private val map = mutableMapOf<String, String>()
  override fun get(key: String): String? = map[key]
  override fun set(key: String, value: String?) {
    if (value == null) map.remove(key) else map[key] = value
  }
}

enum class Phase {
  /** Finding out whether there's a session. */
  Loading,
  SignedOut,
  /** Signed in, but the business questions aren't answered yet. */
  Setup,
  Ready,
  /** The server couldn't be reached at launch. */
  Offline,
}

/**
 * Screens read `phase`, `me`, `lang` (they are Compose state: reading them redraws the screen when
 * they change). Server calls are `suspend`: launch them from a `rememberCoroutineScope()`.
 */
class AppModel(
  val service: LoroService,
  me: Me? = null,
  private val prefs: Prefs = MemoryPrefs(),
  deviceLang: Lang = Lang.ES,
) {
  var phase by mutableStateOf(if (me == null) Phase.Loading else if (me.settings.onboarded) Phase.Ready else Phase.Setup)
    private set
  var me by mutableStateOf(me)
    private set
  private var langState by mutableStateOf(me?.lang ?: Lang.of(prefs.get(LANG_KEY)) ?: deviceLang)

  /** The language before anyone signs in (their pick on the first screen); the account's after. */
  var lang: Lang
    get() = langState
    set(value) {
      langState = value
      prefs.set(LANG_KEY, value.raw)
    }

  val words: Words get() = Words(lang)

  /** Asks the server who this is and goes to the right place. Call at launch and after signing in. */
  suspend fun refresh() {
    try {
      val m = service.me()
      me = m
      lang = m.lang
      phase = if (m.settings.onboarded) Phase.Ready else Phase.Setup
    } catch (e: ApiError) {
      if (e.signedOut || e.status == 401) {
        me = null
        phase = Phase.SignedOut
      } else if (me == null) {
        // Keep what's on screen if we already know who it is; otherwise say we couldn't connect.
        phase = Phase.Offline
      }
    }
  }

  suspend fun signOut() {
    try {
      service.logout()
    } catch (_: ApiError) {
      // Signing out always works on this phone, even with no connection.
    }
    me = null
    phase = Phase.SignedOut
  }

  /** Any screen can pass a failed call here: an ended session sends the app back to sign-in. */
  fun handle(error: Throwable): String {
    if (error is ApiError && error.signedOut) {
      me = null
      phase = Phase.SignedOut
    }
    return words.error(error)
  }

  /** Applies a change the app just saved, without another round trip. */
  fun update(change: (Me) -> Me) {
    val m = me ?: return
    val next = change(m)
    me = next
    lang = next.lang
    if (phase == Phase.Setup && next.settings.onboarded) phase = Phase.Ready
  }

  companion object {
    const val LANG_KEY = "loro.lang"
  }
}
