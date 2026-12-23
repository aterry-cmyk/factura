import LoroKit
import SwiftUI

// Talking with Loro in text: your questions on the right, his answers on the left beside his
// picture, and the box you write in at the bottom.

public struct ChatView: View {
  @Bindable var model: ChatModel
  let onClose: (() -> Void)?
  var frozenAt: Double?
  @FocusState private var typing: Bool
  @Environment(\.accessibilityReduceMotion) private var reduce
  @Environment(\.compact) private var compact

  /// - Parameter onClose: leave the chat; nil when the chat is a tab of its own (no back button).
  public init(model: ChatModel, onClose: (() -> Void)? = nil, frozenAt: Double? = nil) {
    self.model = model; self.onClose = onClose; self.frozenAt = frozenAt
  }

  private var w: Words { Words(model.lang) }
  private let end = "end"

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        bar
        ScrollViewReader { proxy in
          ScrollView {
            VStack(spacing: Space.sm) {
              if model.turns.isEmpty && !model.busy {
                opening
              }
              ForEach(model.turns) { turn in
                ChatBubble(text: model.text(for: turn), mine: turn.mine, frozenAt: frozenAt)
                  .transition(.rise)
              }
              if model.busy {
                ThinkingBubble(label: w("Loro está pensando…", "Loro is thinking…"), frozenAt: frozenAt)
                  .transition(.rise)
              }
              Color.clear.frame(height: 1).id(end)
            }
            .padding(.horizontal, Space.md)
            .padding(.top, Space.xs)
            .padding(.bottom, Space.xs)
          }
          .scrollBounceBehavior(.basedOnSize)
          .dismissesKeyboardOnScroll()
          .onAppear { proxy.scrollTo(end, anchor: .bottom) }
          // A new message slides the list to its end; words arriving just keep it there.
          .onChange(of: model.turns.count) { withAnimation(reduce ? nil : Motion.move) { proxy.scrollTo(end, anchor: .bottom) } }
          .onChange(of: model.busy) { withAnimation(reduce ? nil : Motion.move) { proxy.scrollTo(end, anchor: .bottom) } }
          .onChange(of: model.revealedWords) { proxy.scrollTo(end, anchor: .bottom) }
          .onChange(of: typing) { if typing { withAnimation(reduce ? nil : Motion.move) { proxy.scrollTo(end, anchor: .bottom) } } }
        }
        if let error = model.error {
          NoticeLine(kind: .bad, text: error)
            .padding(.horizontal, Space.md)
            .padding(.top, Space.xs)
            .transition(.rise)
        }
        composer
      }
    }
    .task {
      model.instant = reduce
      await model.loadSuggestions()
    }
    .onChange(of: reduce) { model.instant = reduce }
    .motion(Motion.move, value: model.turns.count)
    .motion(Motion.move, value: model.busy)
    .motion(Motion.quick, value: model.error)
  }

  // MARK: Top

  @ViewBuilder private var bar: some View {
    let clear = Group {
      if !model.turns.isEmpty {
        LoroButton(w("Borrar", "Clear"), kind: .quiet, size: .compact, fill: false) { model.clear() }
          .disabled(model.busy)
          .transition(.opacity)
      }
    }
    if let onClose {
      PushedBar("Loro", lang: model.lang, onBack: onClose) { clear }
    } else {
      TopBar("Loro") { clear }
    }
  }

  // MARK: Before the first question

  private var opening: some View {
    VStack(spacing: Space.md) {
      MascotBadge(typing ? .attentive : .hello, diameter: compact ? 72 : 104, frozenAt: frozenAt)
      Text(w("Pregúntame lo que quieras de lo que ves aquí: cuánto falta por cobrar, qué sigue, dónde está algo en la app.",
             "Ask me anything about what you see here: what's left to collect, what's next, where something is in the app."))
        .loroText(.body).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.xs)
      if !model.suggestions.isEmpty {
        FlowLayout(spacing: Space.xxs, centered: true) {
          ForEach(model.suggestions, id: \.self) { s in
            Chip(s) { Task { await model.send(s) } }
          }
        }
        .transition(.opacity)
      }
    }
    .frame(maxWidth: .infinity)
    .padding(.top, compact ? Space.xs : Space.xl)
    .motion(Motion.quick, value: model.suggestions)
  }

  // MARK: The box you write in

  private var composer: some View {
    HStack(alignment: .bottom, spacing: Space.xs) {
      TextField(text: $model.draft, axis: .vertical) {
        Text(w("Pregúntale a Loro…", "Ask Loro…")).foregroundStyle(Palette.muted.opacity(0.8))
      }
      .textFieldStyle(.plain)
      .font(.loro(.body))
      .foregroundStyle(Palette.ink)
      .lineLimit(1...5)
      .focused($typing)
      .onSubmit { submit() }
      .padding(.vertical, Space.sm + 1)
      .padding(.horizontal, Space.lg)
      .frame(minHeight: Size.field)
      .background(RoundedRectangle(cornerRadius: Radius.xl, style: .continuous).fill(Palette.surface))
      .overlay(RoundedRectangle(cornerRadius: Radius.xl, style: .continuous).strokeBorder(typing ? Palette.sun : Palette.line, lineWidth: typing ? 2 : 1))
      .elevation(.card)
      .contentShape(Rectangle())
      .onTapGesture { typing = true }
      Button {
        Haptic.tap()
        submit()
      } label: {
        Image(systemName: "arrow.up")
          .font(.system(size: 22, weight: .bold))
          .foregroundStyle(model.canSend ? Palette.onForest : Palette.muted)
          .frame(width: Size.field + 4, height: Size.field + 4)
          .background {
            if model.canSend { Circle().fill(Palette.forest).elevation(.card) } else { Circle().fill(Palette.surfaceSoft) }
          }
      }
      .buttonStyle(PressScale(0.92))
      .disabled(!model.canSend)
      .accessibilityLabel(w("Enviar", "Send"))
    }
    .padding(.horizontal, Space.md)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.sm)
    .background(Palette.page)
    .motion(Motion.quick, value: model.canSend)
  }

  private func submit() {
    guard model.canSend else { return }
    // The keyboard stays up: the next question is usually right behind this one.
    typing = true
    Task { await model.send() }
  }
}

// MARK: Bubbles

/// One message. Yours: forest, on the right. Loro's: a white card on the left, with his picture.
struct ChatBubble: View {
  let text: String
  let mine: Bool
  var frozenAt: Double?

  var body: some View {
    HStack(alignment: .bottom, spacing: Space.xs) {
      if mine {
        Spacer(minLength: Space.xxxl)
      } else {
        MascotBadge(.idle, diameter: 28, frozenAt: frozenAt ?? 0)
      }
      Text(text)
        .loroText(.body, color: mine ? Palette.onForest : Palette.ink)
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .textSelection(.enabled)
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        .background(shape.fill(mine ? Palette.forest : Palette.surface))
        .overlay(shape.strokeBorder(mine ? .clear : Palette.line.opacity(0.7), lineWidth: 1))
        // A readable line: a bubble never grows wider than a paragraph should.
        .frame(maxWidth: 360, alignment: mine ? .trailing : .leading)
      if !mine { Spacer(minLength: Space.xl) }
    }
    .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
    .accessibilityElement(children: .combine)
    .accessibilityLabel(mine ? text : "Loro: \(text)")
  }

  /// Round everywhere except the corner that points at who said it.
  private var shape: UnevenRoundedRectangle {
    UnevenRoundedRectangle(
      topLeadingRadius: Radius.lg, bottomLeadingRadius: mine ? Radius.lg : Space.xxs,
      bottomTrailingRadius: mine ? Space.xxs : Radius.lg, topTrailingRadius: Radius.lg, style: .continuous)
  }
}

/// Loro's bubble while he works out the answer: three dots taking turns.
struct ThinkingBubble: View {
  let label: String
  var frozenAt: Double?
  var body: some View {
    HStack(alignment: .bottom, spacing: Space.xs) {
      MascotBadge(.thinking, diameter: 28, frozenAt: frozenAt)
      TypingDots(frozenAt: frozenAt)
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        .frame(minHeight: Size.tap)
        .background(shape.fill(Palette.surface))
        .overlay(shape.strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
      Spacer(minLength: Space.xl)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
  }
  private var shape: UnevenRoundedRectangle {
    UnevenRoundedRectangle(topLeadingRadius: Radius.lg, bottomLeadingRadius: Space.xxs, bottomTrailingRadius: Radius.lg, topTrailingRadius: Radius.lg, style: .continuous)
  }
}

/// Three dots that rise one after another. Still under Reduce Motion.
struct TypingDots: View {
  let frozenAt: Double?
  @Environment(\.accessibilityReduceMotion) private var reduce
  var body: some View {
    Group {
      if let frozenAt { row(at: frozenAt) }
      else if reduce { row(at: 0.5) }
      else { TimelineView(.animation) { c in row(at: c.date.timeIntervalSinceReferenceDate) } }
    }
    .accessibilityHidden(true)
  }
  private func row(at t: Double) -> some View {
    HStack(spacing: 5) {
      ForEach(0..<3, id: \.self) { i in
        let p = (sin(t * 5.5 - Double(i) * 0.9) + 1) / 2
        Circle().fill(Palette.muted).frame(width: 8, height: 8)
          .opacity(0.35 + 0.65 * p)
          .offset(y: -3 * p + 1.5)
      }
    }
  }
}
