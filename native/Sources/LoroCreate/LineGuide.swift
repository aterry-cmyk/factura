import Foundation
import LoroKit

// "¿Cuánto cobrar?" under one line of an invoice or estimate: Loro's typical range for that work
// in his state, his own earlier price when he has one, and three amounts to tap. It only guides.

/// Where the guide for one line stands.
public struct LineGuide: Hashable, Sendable {
  public enum State: Hashable, Sendable {
    case busy
    /// Loro has no guide for this job.
    case none
    /// It didn't come; the sentence to show beside the link.
    case failed(String)
    case ok(guide: PriceGuide, yours: OwnPrice?, place: String)
  }
  /// The description and quantity it was asked for: change either and the link comes back.
  public var of: String
  public var state: State
  public init(of: String, state: State) { self.of = of; self.state = state }
}

public extension CreateRules {
  /// What a guide for this line is asked for, and belongs to: its description and its quantity.
  static func guideKey(_ line: CreateDraft.Line) -> String {
    GuideLogic.lineKey(line.description, quantity: GuideLogic.quantity(line.quantityValue))
  }

  /// The question for one line: priced for the whole job, with the quantity when it isn't 1
  /// (the answer is still for one).
  static func guideAsk(_ line: CreateDraft.Line) -> GuideAsk {
    GuideAsk(description: GuideLogic.job(line.description), unit: .job, quantity: GuideLogic.askedQuantity(GuideLogic.quantity(line.quantityValue)))
  }

  /// "Lo típico: $1,800–$3,200 en MD." for a line, and what follows it: the note and his own number.
  static func guideWords(_ guide: PriceGuide, yours: OwnPrice?, place: String, line: CreateDraft.Line, lang: Lang) -> (typical: String, more: String) {
    let range = GuideLogic.lineRange(guide, quantity: GuideLogic.quantity(line.quantityValue), state: place, lang: lang)
    let more = [guide.note, yours.map { GuideLogic.ownText($0, lang) } ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
    return (GuideLogic.typical(range, lang), more)
  }
}
