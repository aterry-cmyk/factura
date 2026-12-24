import Foundation
import LoroKit
import Observation

// The whole flow for one document: the words go in, Loro's draft comes back, the person checks it,
// and it is saved. Voice and typing both drive this same model; the screens only show it.

@MainActor
@Observable
public final class CreateModel {
  /// How one step of understanding ended.
  public enum Outcome: Hashable, Sendable {
    /// Not enough to work with (too few words, or — spoken — nothing that reads as a job). Nothing
    /// opens. `sayThis` is the line Loro says out loud; `notice` on the model is the line to show.
    case tooLittle(sayThis: String)
    /// Loro wants to ask 1–3 things first. Collect the answers and call `answer(_:)`.
    case questions([FollowUp])
    /// The draft is ready to review. `summary` is what Loro says (and shows) about it.
    case ready(summary: String)
    /// It didn't work. `message` is the sentence to show; in the voice conversation Loro says
    /// `CreateRules.voiceFailure(lang:)` instead.
    case failed(message: String)
    /// The AI isn't switched on at the server: offer typing by hand (`startByHand`), never fake it.
    case notSetUp(message: String)
  }

  /// Where the flow is, for the screens.
  public enum Phase: Hashable, Sendable {
    /// Nothing asked yet.
    case idle
    /// The first pass is running.
    case thinking
    /// Loro's questions are waiting for answers.
    case questions
    /// The second pass (with the answers) is running.
    case writing
    /// The draft is on screen to check and save.
    case review
    /// Understanding stopped: too little, failed, or not set up.
    case stopped(Outcome)
  }

  /// Why a save didn't happen, in sentences.
  public struct SaveError: Error, Equatable, Sendable {
    public var sentences: [String]
    /// All of it as one line.
    public var message: String { sentences.joined(separator: " ") }
  }

  public let service: LoroService
  public let settings: Settings
  /// The app's language (the document's own language is `draft.docLang`).
  public let lang: Lang

  /// The document being reviewed. The screens edit it directly.
  public var draft: CreateDraft
  public private(set) var phase: Phase
  /// Loro's summary of the draft, spoken and shown. Empty for a document typed by hand.
  public private(set) var summary: String
  /// The questions from the first pass.
  public private(set) var questions: [FollowUp]
  /// The on-screen line for the last `.tooLittle`.
  public private(set) var notice: String = ""
  /// The sentence to show when the second pass failed (the questions stay on screen).
  public private(set) var questionError: String?
  /// The last failed call, so the app can react to a session that ended (`AppModel.handle`).
  public private(set) var lastError: APIError?
  /// Saved clients whose name matches what is typed.
  public private(set) var suggestions: [Customer]
  public private(set) var saving = false
  /// Why the last save was refused, one sentence each.
  public private(set) var saveErrors: [String]
  /// The saved document's id, once there is one.
  public private(set) var savedId: String?
  /// What was picked before talking or typing; nil lets Loro tell from the words.
  public private(set) var chosenKind: DocKind?
  /// True when the words came from the voice conversation.
  public private(set) var spoken = false

  /// Lines whose price was sent to "Mis precios", by the line's id.
  public private(set) var priceSaves: [UUID: PriceSave] = [:]

  private var firstPass: ParsedRequest?
  /// Loro's own lead-in to his first question ("Va, una cosita: ¿cuántas ventanas fueron?"), when the server wrote one.
  public private(set) var spokenLead: String?
  private var lookup: Task<Void, Never>?

  public init(service: LoroService, settings: Settings, lang: Lang) {
    self.service = service; self.settings = settings; self.lang = lang
    draft = CreateDraft(settings: settings, lang: lang)
    phase = .idle; summary = ""; questions = []; suggestions = []; saveErrors = []
  }

  /// A model already in a given state, for previews, pictures and picking work back up.
  public init(service: LoroService, settings: Settings, lang: Lang, draft: CreateDraft, phase: Phase = .review, summary: String = "", questions: [FollowUp] = [], suggestions: [Customer] = [], saveErrors: [String] = [], questionError: String? = nil) {
    self.service = service; self.settings = settings; self.lang = lang
    self.draft = draft; self.phase = phase; self.summary = summary; self.questions = questions
    self.suggestions = suggestions; self.saveErrors = saveErrors; self.questionError = questionError
  }

  private var text: CreateText { CreateText(lang) }

  // MARK: Understanding

  /// The first pass: sends the words to Loro and says what happened.
  /// - `chosenKind`: the kind picked on screen (it wins over Loro's guess), or nil.
  /// - `spoken`: true from the voice conversation. Spoken words need at least three, and something
  ///   short with no client and no price is "not a job"; typed text only needs three characters.
  @discardableResult
  public func understand(_ transcript: String, chosenKind: DocKind?, spoken: Bool) async -> Outcome {
    let words = CreateRules.trimmed(transcript)
    self.chosenKind = chosenKind
    self.spoken = spoken
    notice = ""; questionError = nil; lastError = nil; saveErrors = []
    firstPass = nil; questions = []; spokenLead = nil
    draft.transcript = words

    if CreateRules.tooLittle(words, spoken: spoken) {
      notice = spoken ? CreateRules.tooLittleOnScreen(words, lang: lang) : CreateRules.tooLittleSpoken(words, lang: lang)
      draft.transcript = ""
      return stop(.tooLittle(sayThis: CreateRules.tooLittleSpoken(words, lang: lang)))
    }

    phase = .thinking
    let parsed: ParsedRequest
    do {
      parsed = try await service.parse(transcript: words, answers: nil)
    } catch {
      return stop(outcome(for: error))
    }

    if spoken, CreateRules.notAJob(customerName: parsed.customerName, unitPrices: parsed.items.map(\.unitPriceCents), transcript: words) {
      notice = CreateRules.notAJobOnScreen(words, lang: lang)
      draft.transcript = ""
      return stop(.tooLittle(sayThis: CreateRules.notAJobSpoken(lang: lang)))
    }

    if !parsed.questions.isEmpty {
      firstPass = parsed
      questions = parsed.questions
      phase = .questions
      return .questions(parsed.questions)
    }
    return show(parsed)
  }

  /// The voice conversation already has Loro's reading of what was said (it came with the turn):
  /// take it as the first pass, exactly as `understand` would after asking for it.
  @discardableResult
  public func take(_ parsed: ParsedRequest, transcript: String, chosenKind: DocKind?) -> Outcome {
    self.chosenKind = chosenKind
    spoken = true
    notice = ""; questionError = nil; lastError = nil; saveErrors = []
    // A lead-in belongs to one set of questions: an old one is never said before a later question.
    firstPass = nil; questions = []; spokenLead = nil
    draft.transcript = CreateRules.trimmed(transcript)
    if !parsed.questions.isEmpty {
      firstPass = parsed
      questions = parsed.questions
      // How Loro leads into his first question, in his own words.
      spokenLead = parsed.say
      phase = .questions
      return .questions(parsed.questions)
    }
    return show(parsed)
  }

  /// The second pass. Only answered questions are sent; with none answered the first pass is used
  /// as it is. On failure the questions stay, and `questionError` says why.
  @discardableResult
  public func answer(_ answers: [Answer]) async -> Outcome {
    guard let first = firstPass else { return .failed(message: text.errorGeneric) }
    questionError = nil
    let answered = CreateRules.answered(answers)
    guard !answered.isEmpty else { return show(first) }
    phase = .writing
    do {
      return show(try await service.parse(transcript: draft.transcript, answers: answered))
    } catch {
      let out = outcome(for: error)
      switch out {
      case .failed(let message), .notSetUp(let message): questionError = message
      default: questionError = text.errorGeneric
      }
      phase = .questions
      return out
    }
  }

  /// Skips the questions: the first pass already has everything that was said.
  @discardableResult
  public func skipQuestions() async -> Outcome { await answer([]) }

  private func show(_ parsed: ParsedRequest) -> Outcome {
    draft.apply(parsed, chosenKind: chosenKind)
    // Loro's own words about the draft when the server sent them; the plain summary otherwise.
    let said = CreateRules.trimmed(parsed.say ?? "")
    summary = said.isEmpty ? draft.summary(lang: lang) : said
    phase = .review
    if !parsed.customerName.isEmpty {
      let name = parsed.customerName
      Task { await findCustomers(name) }
    }
    return .ready(summary: summary)
  }

  private func stop(_ outcome: Outcome) -> Outcome {
    phase = .stopped(outcome)
    return outcome
  }

  private func outcome(for error: Error) -> Outcome {
    let e = (error as? APIError) ?? APIError(code: "failed")
    lastError = e
    let w = Words(lang)
    if e.notSetUp { return .notSetUp(message: text.notConnected) }
    if e.planBlock { return .failed(message: w.message(for: e.code)) }
    if e.code == "not_understood" || e.code == "offline" { return .failed(message: w.message(for: e.code)) }
    return .failed(message: text.errorGeneric)
  }

  /// "Escribir a mano": straight to review with one empty line to fill in. What was typed or said
  /// before stays as "what I heard".
  public func startByHand(kind: DocKind? = nil) {
    let words = draft.transcript
    draft = CreateDraft(settings: settings, lang: lang, kind: kind ?? chosenKind ?? .invoice)
    draft.transcript = words
    draft.addLine()
    summary = ""; questions = []; firstPass = nil; saveErrors = []; questionError = nil
    phase = .review
  }

  /// Puts the flow where an outcome obtained elsewhere (the voice conversation) left it. Only needed
  /// when the outcome didn't come from this model's own `understand` / `answer`.
  public func adopt(_ outcome: Outcome) {
    switch outcome {
    case .questions(let list):
      if questions.isEmpty { questions = list }
      phase = .questions
    case .ready(let said):
      if summary.isEmpty { summary = said }
      phase = .review
    case .tooLittle, .failed, .notSetUp:
      phase = .stopped(outcome)
    }
  }

  // MARK: Reviewing

  /// Invoice or estimate. Loro's summary is said again for the new kind.
  public func setKind(_ kind: DocKind) {
    guard draft.kind != kind else { return }
    draft.kind = kind
    if !summary.isEmpty { summary = draft.summary(lang: lang) }
  }

  /// Everything that still stops the save, checked the way the server will check it.
  public var problems: CreateRules.Problems { CreateRules.problems(draft, lang: lang) }
  public var canContinue: Bool { !saving && savedId == nil && problems.isEmpty }
  /// The details, in plain words, for the review page.
  public var terms: [CreateRules.Term] { CreateRules.terms(draft, lang: lang) }
  /// True once closing would throw work away.
  public var hasWork: Bool { phase == .review && savedId == nil && draft.hasWork }

  /// Call when the client's name changes: looks for saved clients a moment after the typing stops.
  public func customerNameChanged() {
    lookup?.cancel()
    let name = draft.customer.name
    lookup = Task { [weak self] in
      try? await Task.sleep(nanoseconds: 300_000_000)
      guard !Task.isCancelled else { return }
      await self?.findCustomers(name)
    }
  }

  private func findCustomers(_ name: String) async {
    guard CreateRules.trimmed(name).count >= 2 else { suggestions = []; return }
    guard let found = try? await service.searchCustomers(name) else { return }
    if draft.customer.name == name { suggestions = found }
  }

  /// The suggestions worth showing: none once the client on screen already is one of them.
  public var visibleSuggestions: [Customer] {
    let phone = CreateRules.normalizePhone(draft.customer.phone)
    return suggestions.contains { $0.email != draft.customer.email || CreateRules.normalizePhone($0.phone) != phone } ? suggestions : []
  }

  /// Fills all four of the client's fields from a saved client.
  public func pick(_ customer: Customer) {
    lookup?.cancel()
    var c = customer
    c.phone = Phone.pretty(c.phone)
    draft.customer = c
    suggestions = []
  }

  /// The draft changed after a refused save: the old reasons no longer describe it.
  public func clearSaveErrors() {
    if !saveErrors.isEmpty { saveErrors = [] }
  }

  // MARK: Saving a price to his list

  /// Where "Guardar como mi precio" stands for a line: nil when it hasn't been pressed, or when
  /// the line has changed since (a new price can be saved again).
  public func priceSave(for line: CreateDraft.Line) -> PriceSave.State? {
    guard let s = priceSaves[line.id] else { return nil }
    return CreateRules.myPriceDraft(line) == s.draft ? s.state : nil
  }

  /// Saves a line's price to "Mis precios". Once saved, the line says so and can't be sent again
  /// as it is; a failure says why under the line.
  public func saveAsMyPrice(_ id: UUID) async {
    guard let line = draft.lines.first(where: { $0.id == id }), let price = CreateRules.myPriceDraft(line) else { return }
    switch priceSave(for: line) {
    case .saving, .saved: return
    case .failed, nil: break
    }
    priceSaves[id] = PriceSave(state: .saving, draft: price)
    do {
      _ = try await service.saveMyPrices([price])
      priceSaves[id] = PriceSave(state: .saved, draft: price)
      Haptic.success()
    } catch {
      let e = (error as? APIError) ?? APIError(code: "failed")
      lastError = e
      let w = Words(lang)
      let why: String
      if e.planBlock || e.code == "offline" {
        why = w.message(for: e.code)
      } else if e.notSetUp {
        why = w("Mis precios todavía no está conectado.", "My prices isn't connected yet.")
      } else {
        why = w("No se pudo guardar el precio. Intenta otra vez.", "Couldn't save the price. Try again.")
      }
      priceSaves[id] = PriceSave(state: .failed(why), draft: price)
      Haptic.error()
    }
  }

  // MARK: Saving

  /// Saves the document as a draft on the server and returns its id. Nothing is sent while a
  /// problem is still open. A refusal comes back as sentences (also kept in `saveErrors`).
  @discardableResult
  public func save() async -> Result<String, SaveError> {
    if let savedId { return .success(savedId) }
    guard !saving else { return .failure(SaveError(sentences: [])) }
    let open = problems
    guard open.isEmpty else {
      saveErrors = open.sentences
      return .failure(SaveError(sentences: saveErrors))
    }
    saving = true
    saveErrors = []
    defer { saving = false }
    do {
      let id = try await service.createDocument(draft.newDocument())
      savedId = id
      return .success(id)
    } catch {
      let e = (error as? APIError) ?? APIError(code: "failed")
      lastError = e
      let w = Words(lang)
      if e.planBlock {
        saveErrors = [w.message(for: e.code)]
      } else if !e.errors.isEmpty {
        var seen: [String] = []
        for s in e.errors.map({ CreateRules.errorText($0, lang: lang) }) where !seen.contains(s) { seen.append(s) }
        saveErrors = seen
      } else if e.code == "offline" {
        saveErrors = [w.message(for: "offline")]
      } else {
        saveErrors = [text.errorGeneric]
      }
      return .failure(SaveError(sentences: saveErrors))
    }
  }
}
