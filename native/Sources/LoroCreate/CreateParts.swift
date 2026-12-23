import LoroKit
import SwiftUI

// The pieces the create screens share: Loro's message, the person's message, chips that wrap,
// a field that grows, the invoice | estimate switch, notes. All built from the design system.

// MARK: Chips and words that wrap

/// Lays its children out left to right and wraps to the next row, like words in a paragraph.
struct Flow: Layout {
  var spacing: CGFloat = Space.xs
  var lineSpacing: CGFloat = Space.xxs

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    arrange(width: proposal.width ?? .infinity, subviews).size
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let rows = arrange(width: bounds.width, subviews)
    for (i, frame) in rows.frames.enumerated() {
      subviews[i].place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: ProposedViewSize(frame.size))
    }
  }

  private func arrange(width: CGFloat, _ subviews: Subviews) -> (size: CGSize, frames: [CGRect]) {
    var frames: [CGRect] = []
    var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, widest: CGFloat = 0
    for view in subviews {
      var size = view.sizeThatFits(.unspecified)
      // Something wider than the row (a long name on a chip) gets the whole row and wraps inside.
      if size.width > width { size = view.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
      if x > 0, x + size.width > width {
        x = 0
        y += rowHeight + lineSpacing
        rowHeight = 0
      }
      frames.append(CGRect(origin: CGPoint(x: x, y: y), size: size))
      x += size.width + spacing
      rowHeight = max(rowHeight, size.height)
      widest = max(widest, x - spacing)
    }
    return (CGSize(width: widest, height: y + rowHeight), frames)
  }
}

// MARK: Messages

/// A message from Loro: his badge, and what he says beside it.
struct LoroSays<Content: View>: View {
  let mood: LoroMood
  let frozenAt: Double?
  let content: Content
  @Environment(\.compact) private var compact
  init(_ mood: LoroMood, frozenAt: Double? = nil, @ViewBuilder content: () -> Content) {
    self.mood = mood; self.frozenAt = frozenAt; self.content = content()
  }
  var body: some View {
    HStack(alignment: .top, spacing: Space.sm) {
      MascotBadge(mood, diameter: compact ? 52 : 60, frozenAt: frozenAt)
      content
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Bubble.shape.fill(Palette.surface))
        .overlay(Bubble.shape.strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
        .elevation(.card)
    }
  }
}

enum Bubble {
  static var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }
}

/// What the person said or typed, as their own message on the right.
struct MyMessage: View {
  let text: String
  var lines = 8
  var body: some View {
    HStack(spacing: 0) {
      Spacer(minLength: Space.xxl)
      Text(text)
        .loroText(.body, color: Palette.page)
        .lineLimit(lines)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        // Ink on the page colour: dark on light, and the other way round at night.
        .background(Bubble.shape.fill(Palette.ink))
    }
  }
}

/// Loro on his soft sun circle, the way he stands on the voice screen.
struct LoroStage: View {
  let mood: LoroMood
  let side: CGFloat
  let frozenAt: Double?
  init(_ mood: LoroMood, side: CGFloat, frozenAt: Double? = nil) { self.mood = mood; self.side = side; self.frozenAt = frozenAt }
  var body: some View {
    ZStack {
      Circle().fill(Palette.sunSoft).frame(width: side * 0.8, height: side * 0.8)
      Mascot(mood, size: side * 0.74, frozenAt: frozenAt)
    }
    .frame(width: side, height: side)
  }
}

/// Text that arrives a word at a time, the way Loro says it. Whole at once under Reduce Motion.
struct WordsAppearing: View {
  let text: String
  let animated: Bool
  @Environment(\.accessibilityReduceMotion) private var reduce
  @State private var shown = false
  /// The web stops staggering after 60 words; the rest arrive together.
  private let beat = 0.028

  var body: some View {
    let words = text.split(separator: " ").map(String.init)
    let moving = animated && !reduce
    Flow(spacing: 4, lineSpacing: 3) {
      ForEach(Array(words.enumerated()), id: \.offset) { i, word in
        Text(word)
          .loroText(.body)
          .opacity(shown || !moving ? 1 : 0)
          .offset(y: shown || !moving ? 0 : 14)
          .animation(moving ? Motion.move.delay(Double(min(i, 60)) * beat) : nil, value: shown)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(text)
    .onAppear { shown = true }
  }
}

/// Three dots taking turns: Loro is working on it. (The same dots as the voice screen.)
struct WritingDots: View {
  let frozenAt: Double?
  var body: some View {
    Group {
      if let frozenAt { row(at: frozenAt) }
      else { TimelineView(.animation) { c in row(at: c.date.timeIntervalSinceReferenceDate) } }
    }
    .accessibilityHidden(true)
  }
  private func row(at t: Double) -> some View {
    HStack(spacing: 6) {
      ForEach(0..<3, id: \.self) { i in
        let p = (sin(t * 5 - Double(i) * 0.9) + 1) / 2
        Circle().fill(Palette.sunDeep).frame(width: 9, height: 9)
          .scaleEffect(0.7 + 0.5 * p).opacity(0.45 + 0.55 * p)
      }
    }
  }
}

// MARK: Fields and switches

/// A labelled field that grows with what's written (a long name, a description, notes). It looks
/// like `LoroField`; Return still means "done", it never adds a line.
struct LongField: View {
  let label: String?
  @Binding var text: String
  let placeholder: String
  let lines: ClosedRange<Int>
  let typing: Typing
  let error: String?
  @FocusState private var focused: Bool

  /// How the keyboard helps: sentences, a name (each word capitalised), exactly what's typed
  /// (a link, a username), or an email address.
  enum Typing { case sentences, words, exact, email }

  init(_ label: String? = nil, text: Binding<String>, placeholder: String = "", lines: ClosedRange<Int> = 1...4, typing: Typing = .sentences, error: String? = nil) {
    self.label = label; self._text = text; self.placeholder = placeholder; self.lines = lines; self.typing = typing; self.error = error
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if let label { Text(label).loroText(.caption, color: Palette.muted) }
      TextField(text: $text, axis: .vertical) { Text(placeholder).foregroundStyle(Palette.muted.opacity(0.7)) }
        .textFieldStyle(.plain)
        .font(.loro(.body))
        .foregroundStyle(Palette.ink)
        .lineLimit(lines)
        .focused($focused)
        .typing(typing)
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm + 2)
        .frame(minHeight: Size.field)
        .background(shape.fill(Palette.surface))
        .overlay(shape.strokeBorder(error != nil ? Palette.bad : focused ? Palette.green : Palette.line, lineWidth: focused || error != nil ? 2 : 1))
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
        .accessibilityLabel(label ?? placeholder)
        .motion(Motion.quick, value: focused)
      if let error {
        Label(error, systemImage: "exclamationmark.circle.fill").loroText(.caption, color: Palette.bad).transition(.rise)
      }
    }
    .motion(Motion.quick, value: error)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
}

extension View {
  /// What the iPhone keyboard shows, capitalises and corrects.
  @ViewBuilder func typing(_ typing: LongField.Typing) -> some View {
    #if os(iOS)
    let caps: TextInputAutocapitalization = typing == .words ? .words : (typing == .sentences ? .sentences : .never)
    let asTyped = typing == .exact || typing == .email
    self.textInputAutocapitalization(caps)
      .autocorrectionDisabled(asTyped)
      .keyboardType(typing == .email ? .emailAddress : .default)
    #else
    self
    #endif
  }
  /// Dragging the page puts the keyboard away.
  @ViewBuilder func dragDismissesKeyboard() -> some View {
    #if os(iOS)
    self.scrollDismissesKeyboard(.interactively)
    #else
    self
    #endif
  }
}

/// Factura | Estimado: the same capsule switch as the top of the voice screen.
struct KindSwitch: View {
  let kind: DocKind
  let lang: Lang
  let pick: (DocKind) -> Void
  var body: some View {
    let t = CreateText(lang)
    HStack(spacing: 0) {
      ForEach(DocKind.allCases, id: \.self) { k in
        Button {
          guard k != kind else { return }
          Haptic.select()
          pick(k)
        } label: {
          Text(t.kind(k))
            .loroText(.caption, color: kind == k ? Palette.forest : Palette.muted)
            .fontWeight(kind == k ? .bold : .medium)
            .lineLimit(1).minimumScaleFactor(0.8)
            .padding(.horizontal, Space.xs)
            .frame(maxWidth: .infinity, minHeight: Size.buttonCompact)
            .background(Capsule().fill(kind == k ? Palette.sun : .clear))
            .frame(minHeight: Size.tap)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScale())
        .accessibilityAddTraits(kind == k ? .isSelected : [])
      }
    }
    .padding(.horizontal, Space.xxs)
    .background(Capsule().fill(Palette.surfaceSoft).frame(height: Size.buttonCompact + Space.xs))
    .motion(Motion.quick, value: kind)
  }
}

/// A short line that needs noticing: a warning to act on, or something that went wrong.
struct Note: View {
  enum Tone { case warn, bad, quiet }
  let lines: [String]
  let tone: Tone
  init(_ text: String, tone: Tone = .warn) { lines = [text]; self.tone = tone }
  init(_ lines: [String], tone: Tone = .warn) { self.lines = lines; self.tone = tone }
  var body: some View {
    HStack(alignment: .top, spacing: Space.xs) {
      Image(systemName: tone == .bad ? "exclamationmark.circle.fill" : tone == .warn ? "exclamationmark.triangle.fill" : "info.circle.fill")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(color)
        .padding(.top, 1)
      VStack(alignment: .leading, spacing: Space.xxs) {
        ForEach(lines, id: \.self) { line in
          Text(line).loroText(.caption, color: color).fixedSize(horizontal: false, vertical: true)
        }
      }
      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.xs + 2)
    .background(RoundedRectangle(cornerRadius: Radius.md, style: .continuous).fill(fill))
    .accessibilityElement(children: .combine)
  }
  private var color: Color {
    switch tone {
    case .warn: Palette.warn
    case .bad: Palette.bad
    case .quiet: Palette.muted
    }
  }
  private var fill: Color {
    switch tone {
    case .warn: Palette.warnSoft
    case .bad: Palette.badSoft
    case .quiet: Palette.surfaceSoft
    }
  }
}

/// A question inside a page (the details sheet): bigger than a label, smaller than a title.
struct Ask: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).loroText(.heading).fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityAddTraits(.isHeader)
  }
}

/// The close button and whatever sits beside it, at the top of a create screen.
struct CreateTop<Trailing: View>: View {
  let lang: Lang
  let close: () -> Void
  let trailing: Trailing
  init(lang: Lang, close: @escaping () -> Void, @ViewBuilder trailing: () -> Trailing) {
    self.lang = lang; self.close = close; self.trailing = trailing()
  }
  var body: some View {
    HStack(spacing: Space.xs) {
      IconButton("xmark", label: CreateText(lang).close, look: .surface, action: close)
      trailing
    }
    .padding(.horizontal, Space.sm)
    .frame(minHeight: 52)
  }
}
