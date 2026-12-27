import LoroKit
import SwiftUI

// What the app shows from the moment the words are sent until the document is saved:
// Loro reading → his questions (if any) → the review page. Voice hands over part-way in.

public struct CreateFlow: View {
  /// Where the flow begins.
  public enum Start: Hashable, Sendable {
    /// Text typed on Home: Loro reads it here. `kind` is the kind picked on Home, if any.
    case typed(String, kind: DocKind? = nil)
    /// Something `CreateModel.understand` / `answer` already returned (the voice conversation):
    /// `.questions` opens the questions, `.ready` the review, anything else says what went wrong.
    case outcome(CreateModel.Outcome)
    /// "Escribir a mano": straight to review with one empty line.
    case byHand(DocKind? = nil)
    /// A saved document opened to be changed (`CreateModel(…, editing:)`): straight to review.
    case editing
  }

  let model: CreateModel
  let start: Start
  let frozenAt: Double?
  let onSaved: (String) -> Void
  let onClose: () -> Void
  @State private var began = false
  @State private var asking = false

  public init(model: CreateModel, start: Start, frozenAt: Double? = nil, onSaved: @escaping (String) -> Void, onClose: @escaping () -> Void) {
    self.model = model; self.start = start; self.frozenAt = frozenAt; self.onSaved = onSaved; self.onClose = onClose
  }

  private enum Stage: Hashable { case thinking, questions, review }

  private var stage: Stage {
    switch model.phase {
    case .idle:
      if case .byHand = start { return .review }
      if case .editing = start { return .review }
      return .thinking
    case .thinking, .stopped: return .thinking
    case .questions, .writing: return .questions
    case .review: return .review
    }
  }

  public var body: some View {
    let t = CreateText(model.lang)
    ZStack {
      Palette.page.ignoresSafeArea()
      switch stage {
      case .thinking:
        ThinkingView(
          words: words, lang: model.lang, stopped: stopped, notice: model.notice, frozenAt: frozenAt,
          onRetry: { Task { await model.understand(words, chosenKind: model.chosenKind, spoken: false) } },
          onByHand: { model.startByHand() },
          onClose: close)
          .transition(.step)
      case .questions:
        QuestionsView(model: model, frozenAt: frozenAt, onClose: close)
          .transition(.step)
      case .review:
        ReviewView(model: model, frozenAt: frozenAt, onClose: close, onSaved: onSaved)
          .transition(.step)
      }
    }
    .motion(Motion.move, value: stage)
    .task {
      guard !began else { return }
      began = true
      await begin()
    }
    .confirmationDialog(model.editing == nil ? t.leaveTitle(model.draft.kind) : t.leaveEditTitle, isPresented: $asking, titleVisibility: .visible) {
      Button(model.editing == nil ? t.leave : t.leaveEdit, role: .destructive, action: onClose)
      Button(t.stay, role: .cancel) {}
    } message: {
      Text(model.editing == nil ? t.leaveMessage : t.leaveEditMessage)
    }
  }

  /// The words on screen while Loro reads: the model's once it has them, else the ones typed.
  private var words: String {
    if !model.draft.transcript.isEmpty { return model.draft.transcript }
    if case .typed(let text, _) = start { return CreateRules.trimmed(text) }
    return ""
  }

  private var stopped: CreateModel.Outcome? {
    if case .stopped(let outcome) = model.phase { return outcome }
    return nil
  }

  private func begin() async {
    switch start {
    case .typed(let text, let kind):
      // Only when nothing has been asked yet: coming back to this view never sends it twice.
      if model.phase == .idle { await model.understand(text, chosenKind: kind, spoken: false) }
    case .outcome(let outcome):
      if model.phase == .idle || model.phase == .thinking { model.adopt(outcome) }
    case .byHand(let kind):
      if model.phase == .idle { model.startByHand(kind: kind) }
    case .editing:
      // The model was made from the document: it is already on the review page.
      break
    }
  }

  /// Leaving asks first once there's a draft that would be lost.
  private func close() {
    if model.hasWork {
      Haptic.warning()
      asking = true
    } else {
      onClose()
    }
  }
}
