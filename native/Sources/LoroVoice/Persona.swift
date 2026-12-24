import Foundation
import LoroKit

// How Loro words what he says out loud. The facts never change here (amounts, names, the items):
// only his openers, so he sounds like a friend from the owner's own country instead of reading the
// same stiff line every time. The same table is in the web app (lib/persona.ts); keep them equal.

public struct Persona: Equatable, Sendable {
  public let lang: Lang
  /// The owner's country code ("PE").
  public let country: String
  /// True when Loro speaks the way people do in that country.
  public let local: Bool

  public init(lang: Lang, country: String, local: Bool) {
    self.lang = lang; self.country = country; self.local = local
  }

  /// From the saved settings, by the server's rule (`speaksLocal` in lib/voice.ts): he chose a
  /// "your country's accent" voice, or chose none and is from somewhere other than the US.
  public init(settings: LoroKit.Settings) {
    let known = Persona.friends[settings.country] != nil
    let picked = settings.voiceName
    let local: Bool
    if settings.lang != .es {
      local = false
    } else if picked.hasPrefix("openai:"), !picked.hasSuffix(":en") {
      local = known && picked.hasSuffix(":local")
    } else {
      local = known
    }
    self.init(lang: settings.lang, country: settings.country, local: local)
  }

  /// What friends call each other there.
  static let friends: [String: String] = [
    "MX": "compa", "PR": "mi pana", "DO": "manito", "CU": "asere", "GT": "mano", "SV": "maje", "HN": "maje", "NI": "maje",
    "CO": "parce", "VE": "mi pana", "EC": "pana", "PE": "causa", "AR": "che",
  ]
  /// The first thing he says when he has the job, where a country has its own way of saying "on it".
  static let onIt: [String: String] = [
    "MX": "Órale, compa, ya te la armo.", "PE": "Ya, causa, ahorita te la armo.", "CO": "De una, parce, ya te la armo.",
    "AR": "Dale, che, ya te la armo.", "CU": "Dale, asere, ya te la armo.", "DO": "Tranquilo, manito, ya te la armo.",
  ]

  /// What friends call each other in his country, or "" when Loro keeps it neutral.
  public var friend: String { lang == .es && local ? (Persona.friends[country] ?? "") : "" }

  /// The ways he can say each thing; one is picked each time so he doesn't repeat himself.
  public var acks: [String] {
    if lang == .en { return ["Got it, putting it together.", "On it, give me a second.", "You got it, one moment."] }
    let f = friend
    if f.isEmpty { return ["Dale, ya te la armo.", "Listo, dame un segundito.", "Va, ahorita te la tengo."] }
    return [Persona.onIt[country] ?? "Dale, \(f), ya te la armo.", "Listo, \(f), dame un segundito.", "Va, \(f), ahorita te la tengo."]
  }
  public var readies: [String] {
    if lang == .en { return ["Done!", "All set.", "Here you go."] }
    let f = friend
    return f.isEmpty ? ["¡Listo!", "Ya quedó.", "Aquí está."] : ["¡Listo, \(f)!", "Ya quedó, \(f).", "Aquí está, \(f)."]
  }
  public var gos: [String] {
    if lang == .en { return ["Okay.", "Got it."] }
    let f = friend
    return f.isEmpty ? ["Va.", "Bien."] : ["Va, \(f).", "Bien, \(f)."]
  }

  private func pick(_ list: [String], _ n: Int) -> String { list[abs(n) % list.count] }

  /// What he says the moment the owner stops talking, while the invoice is being worked out.
  public func ack(pick n: Int = Int.random(in: 0..<3)) -> String { pick(acks, n) }

  /// One of Loro's standard lines in his own manner: the stiff opener ("Listo.", "Bien.", "No te
  /// escuché.") becomes the way he'd say it. Everything after the opener is left exactly as it was.
  /// A line already in his manner, or not one of his standard ones, comes back unchanged.
  public func flavor(_ line: String, pick n: Int = Int.random(in: 0..<6)) -> String {
    let f = friend
    // Neutral Spanish and English keep the standard wording as it is.
    if f.isEmpty { return line }
    let swaps: [(String, String)] = [
      ("Listo. ", pick(readies, n) + " "), ("Bien. ", pick(gos, n) + " "),
      ("No te escuché. ", "No te escuché, \(f). "), ("Necesito un poco más. ", "Necesito un poco más, \(f). "),
      ("No te entendí. ", "No te entendí, \(f). "), ("No escuché un trabajo. ", "No escuché un trabajo, \(f). "),
    ]
    for (from, to) in swaps where line.hasPrefix(from) { return to + line.dropFirst(from.count) }
    return line
  }
}
