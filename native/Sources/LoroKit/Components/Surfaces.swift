import SwiftUI

// Cards, fields, progress, status pills, rows: the surfaces every screen is made of.

// MARK: Card

public struct Card<Content: View>: View {
  public enum Tone { case surface, forest, soft, sun }
  let tone: Tone
  let padding: CGFloat
  let content: Content
  public init(_ tone: Tone = .surface, padding: CGFloat = Space.card, @ViewBuilder content: () -> Content) {
    self.tone = tone; self.padding = padding; self.content = content()
  }
  public var body: some View {
    content
      .padding(padding)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(shape.fill(fill))
      .overlay(shape.strokeBorder(tone == .surface ? Palette.line.opacity(0.7) : .clear, lineWidth: 1))
      .elevation(tone == .surface ? .card : Elevation(color: .clear, radius: 0, y: 0))
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }
  private var fill: Color {
    switch tone {
    case .surface: Palette.surface
    case .forest: Palette.forest
    case .soft: Palette.surfaceSoft
    case .sun: Palette.sunSoft
    }
  }
}

// MARK: Field

/// A labelled text field. One height, one focus ring, an error line under it when there is one.
public struct LoroField: View {
  public enum Kind { case text, email, phone, password, number, name }
  let label: String
  let placeholder: String
  @Binding var text: String
  let kind: Kind
  let error: String?
  let onSubmit: () -> Void
  @FocusState private var focused: Bool
  @State private var reveal = false

  public init(_ label: String, text: Binding<String>, placeholder: String = "", kind: Kind = .text, error: String? = nil, onSubmit: @escaping () -> Void = {}) {
    self.label = label; self._text = text; self.placeholder = placeholder; self.kind = kind; self.error = error; self.onSubmit = onSubmit
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(label).loroText(.caption, color: Palette.muted)
      HStack(spacing: Space.xs) {
        Group {
          if kind == .password && !reveal {
            SecureField("", text: $text)
          } else {
            TextField("", text: $text)
          }
        }
        .textFieldStyle(.plain)
        .font(.loro(.body))
        .foregroundStyle(Palette.ink)
        .focused($focused)
        .onSubmit(onSubmit)
        .inputTraits(kind)
        .accessibilityLabel(label)
        // The example text is drawn here, not by the system, so it is always quiet grey.
        .background(alignment: .leading) {
          if text.isEmpty {
            Text(placeholder).loroText(.body, color: Palette.muted.opacity(0.55)).lineLimit(1)
              .allowsHitTesting(false).accessibilityHidden(true)
          }
        }
        if kind == .password {
          Button {
            reveal.toggle()
          } label: {
            Image(systemName: reveal ? "eye.slash" : "eye")
              .font(.system(size: 17, weight: .medium))
              .foregroundStyle(Palette.muted)
              .frame(width: Size.tap, height: Size.tap)
              .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .accessibilityLabel(reveal ? "Ocultar" : "Mostrar")
        }
      }
      .padding(.leading, Space.md)
      .padding(.trailing, kind == .password ? Space.xxs : Space.md)
      .frame(minHeight: Size.field)
      .background(shape.fill(Palette.surface))
      .overlay(shape.strokeBorder(ring, lineWidth: focused || error != nil ? 2 : 1))
      .contentShape(Rectangle())
      .onTapGesture { focused = true }
      .motion(Motion.quick, value: focused)
      if let error {
        Label(error, systemImage: "exclamationmark.circle.fill")
          .loroText(.caption, color: Palette.bad)
          .transition(.rise)
      }
    }
    .motion(Motion.quick, value: error)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
  private var ring: Color { error != nil ? Palette.bad : focused ? Palette.green : Palette.line }
}

extension View {
  @ViewBuilder func inputTraits(_ kind: LoroField.Kind) -> some View {
    #if os(iOS)
    switch kind {
    case .email: self.keyboardType(.emailAddress).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
    case .phone: self.keyboardType(.phonePad).textContentType(.telephoneNumber)
    case .password: self.textContentType(.password).textInputAutocapitalization(.never).autocorrectionDisabled()
    case .number: self.keyboardType(.decimalPad)
    case .name: self.textContentType(.name).textInputAutocapitalization(.words)
    case .text: self
    }
    #else
    self
    #endif
  }
}

// MARK: Progress

/// The bar at the top of a set of questions. It fills with a spring, never jumps.
public struct StepProgress: View {
  let step: Int
  let of: Int
  public init(step: Int, of: Int) { self.step = step; self.of = of }
  public var body: some View {
    GeometryReader { geo in
      ZStack(alignment: .leading) {
        Capsule().fill(Palette.line)
        Capsule().fill(Palette.sun)
          .frame(width: max(8, geo.size.width * CGFloat(step) / CGFloat(max(of, 1))))
      }
    }
    .frame(height: 8)
    .motion(Motion.move, value: step)
    .accessibilityElement()
    .accessibilityLabel("Paso \(step) de \(of)")
  }
}

// MARK: Status pill

public struct StatusPill: View {
  public enum Tone { case neutral, good, wait, bad }
  let text: String
  let tone: Tone
  public init(_ text: String, tone: Tone = .neutral) { self.text = text; self.tone = tone }
  public var body: some View {
    Text(text)
      .loroText(.caption, color: fg)
      .fontWeight(.semibold)
      .padding(.horizontal, Space.xs + 2)
      .padding(.vertical, Space.xxs)
      .background(Capsule().fill(bg))
      .fixedSize()
  }
  private var fg: Color {
    switch tone {
    case .neutral: Palette.muted
    case .good: Palette.green
    case .wait: Palette.warn
    case .bad: Palette.bad
    }
  }
  private var bg: Color {
    switch tone {
    case .neutral: Palette.surfaceSoft
    case .good: Palette.greenSoft
    case .wait: Palette.warnSoft
    case .bad: Palette.badSoft
    }
  }
}

// MARK: Screen scaffolding

/// The page behind every screen, with content kept to a readable column.
public struct Screen<Content: View>: View {
  let content: Content
  public init(@ViewBuilder content: () -> Content) { self.content = content() }
  public var body: some View {
    ZStack {
      Palette.page.ignoresSafeArea()
      GeometryReader { geo in
        content
          .frame(maxWidth: Size.column).frame(maxWidth: .infinity)
          .environment(\.compact, geo.size.height < 620)
      }
    }
  }
}

/// Reads the `compact` flag where it is known: inside a `Screen`. (A view that *contains* its
/// `Screen` can't read the flag itself, because the flag is set below it.)
public struct CompactReader<Content: View>: View {
  @Environment(\.compact) private var compact
  let content: (Bool) -> Content
  public init(@ViewBuilder content: @escaping (Bool) -> Content) { self.content = content }
  public var body: some View { content(compact) }
}

private struct CompactKey: EnvironmentKey { static let defaultValue = false }
public extension EnvironmentValues {
  /// True on a short screen (an iPhone SE, or any phone with the keyboard up): screens tighten
  /// their biggest pieces instead of pushing things off the bottom.
  var compact: Bool {
    get { self[CompactKey.self] }
    set { self[CompactKey.self] = newValue }
  }
}

/// A small heading over a group of rows.
public struct SectionLabel: View {
  let text: String
  public init(_ text: String) { self.text = text }
  public var body: some View {
    Text(text).loroText(.caption, color: Palette.muted).fontWeight(.semibold)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.xxs)
      .accessibilityAddTraits(.isHeader)
  }
}

/// A big choice in a list of choices: a language, a plan, a yes or no.
public struct ChoiceRow<Leading: View>: View {
  let title: String
  let detail: String?
  let on: Bool
  let leading: Leading
  let action: () -> Void
  public init(_ title: String, detail: String? = nil, on: Bool, action: @escaping () -> Void, @ViewBuilder leading: () -> Leading) {
    self.title = title; self.detail = detail; self.on = on; self.action = action; self.leading = leading()
  }
  public var body: some View {
    Button {
      Haptic.select()
      action()
    } label: {
      HStack(spacing: Space.sm) {
        leading
        VStack(alignment: .leading, spacing: 2) {
          Text(title).loroText(.bodyStrong)
          if let detail { Text(detail).loroText(.support, color: Palette.muted) }
        }
        Spacer(minLength: Space.xs)
        Image(systemName: on ? "checkmark.circle.fill" : "circle")
          .font(.system(size: 22, weight: .semibold))
          .foregroundStyle(on ? Palette.green : Palette.line)
          .contentTransition(.symbolEffect(.replace))
      }
      .padding(.horizontal, Space.md)
      .frame(minHeight: 60)
      .background(shape.fill(on ? Palette.sunSoft : Palette.surface))
      .overlay(shape.strokeBorder(on ? Palette.sun : Palette.line, lineWidth: on ? 2 : 1))
      .contentShape(Rectangle())
    }
    .buttonStyle(PressScale(0.98))
    .motion(Motion.quick, value: on)
    .accessibilityAddTraits(on ? .isSelected : [])
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }
}

public extension ChoiceRow where Leading == EmptyView {
  init(_ title: String, detail: String? = nil, on: Bool, action: @escaping () -> Void) {
    self.init(title, detail: detail, on: on, action: action) { EmptyView() }
  }
}
