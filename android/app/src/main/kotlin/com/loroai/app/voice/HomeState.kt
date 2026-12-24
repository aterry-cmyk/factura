package com.loroai.app.voice

import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.Words

// Home: Loro, one question, and the fastest way to answer it — talk, or type.
// The iPhone app's HomeView.swift; this file is the part with no drawing in it.

/** What Home needs to draw itself. The app fills this from the server; previews fill it by hand. */
data class HomeState(
  /** The person's name: the greeting uses the first name, the account button its first letter. */
  val name: String,
  val lang: Lang = Lang.ES,
  /** What is typed in the box so far. */
  val draft: String = "",
  /** Work he left half done, to pick up again. */
  val resume: Resume? = null,
  /** Things he could say, to tap and send. */
  val examples: List<String> = emptyList(),
) {
  data class Resume(val kind: DocKind, val summary: String)

  /** True when there is something to send. */
  val hasText: Boolean get() = draft.isNotBlank()

  /** The letter on the account button. */
  val initial: String get() = name.take(1).uppercase()
}

/** What the person can do on Home. */
class HomeActions(
  /** The yellow microphone: open the voice screen. */
  val talk: () -> Unit = {},
  /** The arrow: send what was typed. */
  val send: (String) -> Unit = {},
  /** The "+": add a photo or plans, or write it by hand. */
  val attach: () -> Unit = {},
  /** The round button with his initial. */
  val account: () -> Unit = {},
  /** Ask Loro (the chat). */
  val chat: () -> Unit = {},
  /** "Seguir" on the card for work left half done. */
  val resume: () -> Unit = {},
  /** The X on that card. */
  val discard: () -> Unit = {},
)

/** Every word on Home. */
object HomeWording {
  fun question(w: Words): String = w("¿Qué hacemos hoy?", "What are we making today?")
  fun hint(w: Words): String = w("Dime el trabajo y te hago la factura o el estimado.", "Tell me the job and I'll write the invoice or estimate.")
  fun askLoro(w: Words): String = w("Pregúntale a Loro", "Ask Loro")
  fun account(w: Words): String = w("Mi cuenta", "My account")
  fun leftOff(w: Words): String = w("Te quedaste aquí", "You left off here")
  fun discard(w: Words): String = w("Descartar", "Discard")
  fun resume(w: Words): String = w("Seguir", "Continue")
  fun forExample(w: Words): String = w("Por ejemplo", "For example")
  fun attach(w: Words): String = w("Agregar foto o planos", "Add a photo or plans")
  fun fieldLabel(w: Words): String = w("Dile a Loro el trabajo", "Tell Loro the job")
  fun placeholder(w: Words): String = w("Dile a Loro el trabajo…", "Tell Loro the job…")
  fun send(w: Words): String = w("Enviar", "Send")
  fun talk(w: Words): String = w("Hablar con Loro", "Talk to Loro")

  /** The round button at the end of the box: send when there is text, talk when there isn't. */
  fun mainButton(hasText: Boolean, w: Words): String = if (hasText) send(w) else talk(w)
}
