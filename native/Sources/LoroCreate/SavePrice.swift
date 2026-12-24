import Foundation
import LoroKit

// "Guardar como mi precio": from the review, a line's price goes into his own price list
// ("Mis precios"), so next time Loro uses it without being told.

public extension CreateRules {
  /// What "Guardar como mi precio" would save for a line; nil when the line doesn't offer it.
  /// Offered for a price that is his: one he said, one he typed, or a suggestion he confirmed —
  /// with a description and an amount above zero. Not for a price that already came from his list
  /// or his earlier documents (it's there already), nor for a suggestion he hasn't confirmed.
  static func myPriceDraft(_ line: CreateDraft.Line) -> PriceDraft? {
    switch line.source {
    case .catalog: return nil
    case .suggested: if !line.confirmed { return nil }
    case .said, .typed: break
    }
    let name = trimmed(line.description)
    guard !name.isEmpty, let cents = line.cents, cents > 0, cents <= maxPriceCents else { return nil }
    // The review has no unit: it is saved as the price of the whole job.
    return PriceDraft(description: name, unit: .job, unitPriceCents: cents)
  }
}

/// Where a line's "Guardar como mi precio" stands.
public struct PriceSave: Hashable, Sendable {
  public enum State: Hashable, Sendable {
    case saving
    case saved
    /// It didn't save; the sentence to show under the line.
    case failed(String)
  }
  public var state: State
  /// What was sent. The line shows the state only while it still says the same.
  public var draft: PriceDraft
  public init(state: State, draft: PriceDraft) { self.state = state; self.draft = draft }
}
