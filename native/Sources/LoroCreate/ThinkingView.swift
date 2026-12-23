import LoroKit
import SwiftUI

// What the person sees after typing the job and sending it: their own words as a message, and Loro
// answering — a line that changes while he reads, then either the draft (the flow moves on) or,
// if it didn't work, why and what to do next. Never a frozen screen.

public struct ThinkingView: View {
  let words: String
  let lang: Lang
  /// Nil while Loro is still reading; the outcome when understanding stopped.
  let stopped: CreateModel.Outcome?
  /// The on-screen sentence for a `.tooLittle` outcome.
  let notice: String
  /// A fixed line (0–3) for still pictures; nil runs the clock.
  let fixedLine: Int?
  let frozenAt: Double?
  let onRetry: () -> Void
  let onByHand: () -> Void
  let onClose: () -> Void
  public init(
    words: String, lang: Lang = .es, stopped: CreateModel.Outcome? = nil, notice: String = "", line: Int? = nil, frozenAt: Double? = nil,
    onRetry: @escaping () -> Void = {}, onByHand: @escaping () -> Void = {}, onClose: @escaping () -> Void = {}
  ) {
    self.words = words; self.lang = lang; self.stopped = stopped; self.notice = notice; self.fixedLine = line; self.frozenAt = frozenAt
    self.onRetry = onRetry; self.onByHand = onByHand; self.onClose = onClose
  }

  public var body: some View {
    Screen {
      ThinkingPage(words: words, lang: lang, stopped: stopped, notice: notice, fixedLine: fixedLine, frozenAt: frozenAt, onRetry: onRetry, onByHand: onByHand, onClose: onClose)
    }
  }
}

/// The page itself, inside `Screen` so it can read `compact`.
private struct ThinkingPage: View {
  let words: String
  let lang: Lang
  let stopped: CreateModel.Outcome?
  let notice: String
  let fixedLine: Int?
  let frozenAt: Double?
  let onRetry: () -> Void
  let onByHand: () -> Void
  let onClose: () -> Void
  @Environment(\.compact) private var compact
  @State private var line = 0
  @State private var shown = false

  private var t: CreateText { CreateText(lang) }
  private var visible: Bool { shown || frozenAt != nil }
  private var current: Int { min(fixedLine ?? line, t.thinkLines.count - 1) }

  var body: some View {
    VStack(spacing: 0) {
      CreateTop(lang: lang, close: onClose) { Spacer(minLength: 0) }
      if !words.isEmpty {
        MyMessage(text: words, lines: compact ? 3 : 6)
          .padding(.horizontal, Space.screen)
          .padding(.top, Space.xs)
          .arrives(0, shown: visible)
      }
      Spacer(minLength: Space.sm)
      stage.arrives(1, shown: visible)
      Spacer(minLength: Space.sm)
      Spacer(minLength: 0)
    }
    .safeAreaInset(edge: .bottom, spacing: 0) { if stopped != nil { actions.transition(.rise) } }
    .onAppear { shown = true }
    .motion(Motion.move, value: stopped)
    .task(id: stopped) {
      // One line every second and a half, stopping on the last, like the web.
      guard stopped == nil, fixedLine == nil else { return }
      line = 0
      while line < t.thinkLines.count - 1 {
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        if Task.isCancelled { return }
        withAnimation(Motion.move) { line += 1 }
      }
    }
  }

  private var mood: LoroMood {
    switch stopped {
    case nil: .thinking
    case .tooLittle: .curious
    case .notSetUp: .attentive
    default: .sorry
    }
  }

  /// Loro, the way he looks on the voice screen while he works, and his answer under him.
  private var stage: some View {
    let side: CGFloat = compact ? 136 : 208
    return VStack(spacing: Space.sm) {
      LoroStage(mood, side: side, frozenAt: frozenAt)
      reply
        .padding(.horizontal, Space.xl)
        .frame(maxWidth: .infinity, minHeight: 64, alignment: .top)
    }
  }

  @ViewBuilder private var reply: some View {
    if let message {
      Text(message)
        .loroText(.bodyStrong).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .transition(.rise)
    } else {
      VStack(spacing: Space.xs) {
        WritingDots(frozenAt: frozenAt).frame(height: 24)
        Text(t.thinkLines[current])
          .loroText(.bodyStrong, color: Palette.muted).multilineTextAlignment(.center)
          .lineLimit(2).minimumScaleFactor(0.85)
          .id(current)
          .transition(.rise)
      }
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.updatesFrequently)
    }
  }

  private var message: String? {
    switch stopped {
    case nil, .questions, .ready: nil
    case .tooLittle(let say): notice.isEmpty ? say : notice
    case .failed(let m), .notSetUp(let m): m
    }
  }

  /// What to do next, with the most useful one as the main button.
  private var actions: some View {
    VStack(spacing: Space.xs) {
      switch stopped {
      case .failed:
        LoroButton(t.tryAgain, action: onRetry)
        LoroButton(t.byHand, kind: .quiet, size: .regular, action: onByHand)
      case .notSetUp:
        LoroButton(t.byHand, action: onByHand)
      default:
        LoroButton(t.goBack, action: onClose)
        LoroButton(t.byHand, kind: .quiet, size: .regular, action: onByHand)
      }
    }
    .padding(.horizontal, Space.screen)
    .padding(.vertical, Space.sm)
    .background(Palette.page)
  }
}
