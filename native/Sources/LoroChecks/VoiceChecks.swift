import Foundation
import LoroKit
import LoroVoice

/// Loro starts on the first sentence while the rest is still being made into sound.
func voiceChecks() {
  // How Loro talks: the same cases as the web app's tests/persona.test.ts.
  let pe = Persona(lang: .es, country: "PE", local: true)
  let hn = Persona(lang: .es, country: "HN", local: true)
  let neutral = Persona(lang: .es, country: "PE", local: false)
  let en = Persona(lang: .en, country: "PE", local: false)
  check(pe.friend == "causa" && hn.friend == "maje" && neutral.friend.isEmpty && en.friend.isEmpty, "persona: what friends are called")
  check(Persona(lang: .es, country: "US", local: true).friend.isEmpty, "persona: no slang for the US")
  check(pe.ack(pick: 0) == "Ya, causa, ahorita te la armo." && hn.ack(pick: 0) == "Dale, maje, ya te la armo.", "persona: answers in his manner")
  check(neutral.ack(pick: 0) == "Dale, ya te la armo." && en.ack(pick: 0) == "Got it, putting it together.", "persona: neutral and English")
  check(Set((0..<3).map { pe.ack(pick: $0) }).count == 3, "persona: not always the same words")
  let summary = "Listo. Una factura para María: Pintura de sala, $450. Total: $450."
  check(pe.flavor(summary, pick: 0) == "¡Listo, causa! Una factura para María: Pintura de sala, $450. Total: $450.", "persona: only the opener changes")
  check(neutral.flavor(summary, pick: 1) == summary, "persona: neutral keeps the standard wording")
  check(en.flavor("Done. An invoice for Maria: Painting, $450. Total: $450.", pick: 0) == "Done. An invoice for Maria: Painting, $450. Total: $450.", "persona: English keeps it too")
  check(hn.flavor("No te escuché. Toca a Loro.") == "No te escuché, maje. Toca a Loro.", "persona: didn't hear")
  check(neutral.flavor("No te escuché. Toca a Loro.") == "No te escuché. Toca a Loro.", "persona: neutral leaves it")
  check(pe.flavor("Bien. ¿Cuántas manos de pintura?", pick: 0) == "Va, causa. ¿Cuántas manos de pintura?", "persona: before a question")
  check(pe.flavor("¿Cuántas manos de pintura?") == "¿Cuántas manos de pintura?", "persona: other lines untouched")
  let once = pe.flavor("Listo. Total: $450.", pick: 0)
  check(pe.flavor(once, pick: 3) == once, "persona: not applied twice")
  var s = Settings(lang: .es, country: "PE")
  check(Persona(settings: s).local, "persona: his country's way by default")
  s.voiceName = "openai:cedar:us"
  check(!Persona(settings: s).local, "persona: neutral when he picked the US Latino voice")
  s.voiceName = "openai:marin:local"
  check(Persona(settings: s).local, "persona: local when he picked his country's accent")
  s.voiceName = ""; s.country = "US"
  check(!Persona(settings: s).local, "persona: neutral in the US")

  let up = Earcon.tone(rising: true)
  check(up.count > 44 && String(data: up.prefix(4), encoding: .ascii) == "RIFF" && String(data: up[8..<12], encoding: .ascii) == "WAVE", "the listening sound is a real WAV")
  check(Earcon.tone(rising: false) != up, "opening and closing sound different")
  check(VoicePieces.split("") == [], "pieces: nothing")
  check(VoicePieces.split("Hola.") == ["Hola."], "pieces: one short sentence stays whole")
  // Something short is one breath, so it doesn't sound read.
  let short = "Listo. Una factura para María: pintura de sala, $450. Total: $450. Revisa los precios sugeridos antes de seguir."
  check(VoicePieces.split(short) == [short], "pieces: a short reply is said in one breath")
  check(VoicePieces.split("Ya quedó.\n\n  Échale   un ojo.") == ["Ya quedó. Échale un ojo."], "pieces: white space is flattened")
  // A long one is cut so he can start on it quickly.
  let long = "Listo. Una factura para María Fernanda Rodríguez: pintura interior de sala y comedor, $450, y los materiales, $120. El total son $570 con todo incluido. Revisa los precios sugeridos antes de seguir, y si algo no cuadra me dices y lo cambiamos."
  let p = VoicePieces.split(long)
  check(p.count >= 2, "pieces: a long reply is cut")
  check((p.first?.count ?? 0) >= 25, "pieces: the first piece isn't a stub")
  check(p.joined(separator: " ") == long, "pieces: nothing lost")
  check(VoicePieces.split("El total es $1,350.50 y vence el 4.").count == 1, "pieces: a decimal point doesn't end a sentence")
}
