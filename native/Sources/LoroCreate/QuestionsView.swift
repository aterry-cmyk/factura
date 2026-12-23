import LoroKit
import SwiftUI

// Loro's one to three quick questions, one at a time: tap an answer, type another, or skip. When
// the last one is answered he writes the document again with the answers (the second pass).

public struct QuestionsView: View {
  let model: CreateModel
  let frozenAt: Double?
  let onClose: () -> Void
  @State private var index: Int
  @State private var answers: [String]
  @State private var other = ""
  @State private var goingBack = false

  /// `startAt` opens on a later question (for pictures and for picking the flow back up).
  public init(model: CreateModel, startAt: Int = 0, frozenAt: Double? = nil, onClose: @escaping () -> Void = {}) {
    self.model = model; self.frozenAt = frozenAt; self.onClose = onClose
    _index = State(initialValue: min(max(startAt, 0), max(model.questions.count - 1, 0)))
    _answers = State(initialValue: model.questions.map { _ in "" })
  }

  private var t: CreateText { CreateText(model.lang) }
  private var questions: [FollowUp] { model.questions }
  private var writing: Bool { model.phase == .writing }

  public var body: some View {
    Screen {
      QuestionsPage(view: self)
    }
    .motion(Motion.move, value: index)
    .motion(Motion.move, value: writing)
  }

  /// Inside `Screen`, so the writing state can size Loro for a short phone.
  private struct QuestionsPage: View {
    let view: QuestionsView
    @Environment(\.compact) private var compact
    var body: some View { view.page(compact: compact) }
  }

  private func page(compact: Bool) -> some View {
      VStack(spacing: 0) {
        WizardBar(
          step: index + 1, of: max(questions.count, 1), canGoBack: !writing, back: back,
          trailingTitle: writing ? nil : t.skip, trailing: { answer("") })
        if writing {
          writingState(compact: compact).transition(.opacity)
        } else if questions.indices.contains(index) {
          Text("\(t.detailsTitle) · \(index + 1) \(t.of) \(questions.count)")
            .loroText(.caption, color: Palette.muted).fontWeight(.semibold)
            .lineLimit(1).minimumScaleFactor(0.8)
            .padding(.horizontal, Space.screen)
            .padding(.top, Space.xs)
            .accessibilityAddTraits(.isHeader)
          question(questions[index])
            .id(index)
            .transition(goingBack ? .stepBack : .step)
        }
      }
  }

  private func question(_ q: FollowUp) -> some View {
    QuestionStep(
      mood: index.isMultiple(of: 2) ? .curious : .attentive,
      title: q.question,
      next: t.next,
      canContinue: !CreateRules.trimmed(other).isEmpty,
      frozenAt: frozenAt,
      onNext: { answer(other) }
    ) {
      VStack(alignment: .leading, spacing: Space.md) {
        if !q.options.isEmpty {
          Flow(spacing: Space.xs, lineSpacing: Space.xxs) {
            ForEach(q.options, id: \.self) { option in
              Chip(option, on: answers[index] == option) { answer(option) }
            }
          }
        }
        LoroField(t.otherAnswerLabel, text: $other, placeholder: t.otherAnswer) {
          if !CreateRules.trimmed(other).isEmpty { answer(other) }
        }
        Text(t.detailsHint).loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        if let error = model.questionError { Note(error, tone: .bad) }
        LoroButton(t.skipAll, kind: .quiet, size: .regular) { finish(answers.enumerated().map { $0.offset < index ? $0.element : "" }) }
      }
    }
  }

  /// While the second pass runs: Loro writing, and a line saying so.
  private func writingState(compact: Bool) -> some View {
    VStack(spacing: Space.sm) {
      Spacer(minLength: Space.md)
      LoroStage(.thinking, side: compact ? 136 : 208, frozenAt: frozenAt)
      WritingDots(frozenAt: frozenAt).frame(height: 24)
      Text(t.writingInvoice)
        .loroText(.bodyStrong, color: Palette.muted).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.xl)
        .accessibilityAddTraits(.updatesFrequently)
      Spacer(minLength: Space.md)
      Spacer(minLength: Space.md)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func back() {
    guard index > 0 else { return onClose() }
    goingBack = true
    other = ""
    index -= 1
  }

  /// One answer in (empty skips it); after the last, Loro writes.
  private func answer(_ value: String) {
    guard questions.indices.contains(index), !writing else { return }
    answers[index] = CreateRules.trimmed(value)
    other = ""
    goingBack = false
    if index + 1 < questions.count {
      index += 1
    } else {
      finish(answers)
    }
  }

  private func finish(_ given: [String]) {
    let list = zip(questions, given).map { Answer(question: $0.question, answer: $1) }
    Task { await model.answer(list) }
  }
}
