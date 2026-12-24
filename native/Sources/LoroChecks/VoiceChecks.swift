import Foundation
import LoroVoice

/// Loro starts on the first sentence while the rest is still being made into sound.
func voiceChecks() {
  let up = Earcon.tone(rising: true)
  check(up.count > 44 && String(data: up.prefix(4), encoding: .ascii) == "RIFF" && String(data: up[8..<12], encoding: .ascii) == "WAVE", "the listening sound is a real WAV")
  check(Earcon.tone(rising: false) != up, "opening and closing sound different")
  check(VoicePieces.split("") == [], "pieces: nothing")
  check(VoicePieces.split("Hola.") == ["Hola."], "pieces: one short sentence stays whole")
  let p = VoicePieces.split("Listo. Una factura para María: pintura de sala, $450. Total: $450. Revisa los precios sugeridos antes de seguir.")
  check(p.count >= 2, "pieces: a long reply is cut")
  check((p.first?.count ?? 0) >= 25, "pieces: the first piece isn't a stub")
  check(p.joined(separator: " ") == "Listo. Una factura para María: pintura de sala, $450. Total: $450. Revisa los precios sugeridos antes de seguir.", "pieces: nothing lost")
  check(VoicePieces.split("El total es $1,350.50 y vence el 4.").count == 1, "pieces: a decimal point doesn't end a sentence")
}
