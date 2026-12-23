import SwiftUI

// Every button in Loro. Three kinds, three sizes, one pressed feel.

public enum ButtonKind {
  /// The one main action on a screen: golden yellow.
  case primary
  /// A second strong action: forest green.
  case strong
  /// Everything else: a quiet outlined surface.
  case quiet
  /// Destructive, quiet until pressed.
  case danger
}

public enum ButtonSize {
  case large, regular, compact
  var height: CGFloat {
    switch self {
    case .large: Size.buttonLarge
    case .regular: Size.button
    case .compact: Size.buttonCompact
    }
  }
  var padding: CGFloat {
    switch self {
    case .large: Space.xl
    case .regular: Space.lg
    case .compact: Space.md
    }
  }
  var text: TypeStyle { self == .compact ? .caption : .bodyStrong }
  var radius: CGFloat { self == .compact ? Radius.pill : Radius.lg }
}

/// Loro's button look. The yellow one sits on a darker edge and sinks into it when pressed.
public struct LoroButtonStyle: ButtonStyle {
  let kind: ButtonKind
  let size: ButtonSize
  let fill: Bool
  let busy: Bool
  @Environment(\.isEnabled) private var enabled

  public init(_ kind: ButtonKind = .primary, size: ButtonSize = .large, fill: Bool = true, busy: Bool = false) {
    self.kind = kind; self.size = size; self.fill = fill; self.busy = busy
  }

  public func makeBody(configuration: Configuration) -> some View {
    let down = configuration.isPressed
    let lip: CGFloat = kind == .primary && size != .compact ? 4 : 0
    HStack(spacing: Space.xs) {
      if busy { ProgressView().tint(foreground).controlSize(.small) }
      configuration.label.lineLimit(1).minimumScaleFactor(0.85)
    }
    .font(size.text.font.weight(.semibold))
    .foregroundStyle(foreground)
    .padding(.horizontal, size.padding)
    .frame(maxWidth: fill ? .infinity : nil, minHeight: size.height)
    .background(shape.fill(background))
    .overlay(shape.strokeBorder(border, lineWidth: 1))
    .offset(y: down ? lip : 0)
    .background(alignment: .bottom) {
      // The edge the yellow button rests on.
      if lip > 0 { shape.fill(enabled ? Palette.sunDeep : .clear).frame(height: size.height).offset(y: lip) }
    }
    .padding(.bottom, lip)
    .scaleEffect(down && lip == 0 ? 0.97 : 1)
    .opacity(enabled || kind == .primary ? 1 : 0.5)
    // A compact button still gets a full-size place to tap.
    .frame(minHeight: Size.tap)
    .contentShape(Rectangle())
    .animation(Motion.press, value: down)
  }

  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: size.radius, style: .continuous) }
  private var background: Color {
    switch kind {
    case .primary: enabled ? Palette.sun : Palette.sunSoft
    // Ink: forest green on a light page, near-white on a dark one, so it never melts into its card.
    case .strong: Palette.ink
    case .quiet, .danger: Palette.surface
    }
  }
  private var foreground: Color {
    switch kind {
    case .primary: enabled ? Palette.forest : Palette.muted
    case .strong: Palette.page
    case .quiet: Palette.ink
    case .danger: Palette.bad
    }
  }
  private var border: Color {
    switch kind {
    case .quiet, .danger: Palette.line
    default: .clear
    }
  }
}

public extension ButtonStyle where Self == LoroButtonStyle {
  static func loro(_ kind: ButtonKind = .primary, size: ButtonSize = .large, fill: Bool = true, busy: Bool = false) -> LoroButtonStyle {
    LoroButtonStyle(kind, size: size, fill: fill, busy: busy)
  }
}

/// A button that also gives the light tap in the hand.
public struct LoroButton<Label: View>: View {
  let kind: ButtonKind
  let size: ButtonSize
  let fill: Bool
  let busy: Bool
  let action: () -> Void
  let label: Label

  public init(_ kind: ButtonKind = .primary, size: ButtonSize = .large, fill: Bool = true, busy: Bool = false, action: @escaping () -> Void, @ViewBuilder label: () -> Label) {
    self.kind = kind; self.size = size; self.fill = fill; self.busy = busy; self.action = action; self.label = label()
  }
  public var body: some View {
    Button {
      Haptic.tap()
      action()
    } label: { label }
      .buttonStyle(.loro(kind, size: size, fill: fill, busy: busy))
      // Busy keeps its colour (it's working, not unavailable) but can't be pressed twice.
      .allowsHitTesting(!busy)
  }
}

public extension LoroButton where Label == Text {
  init(_ title: String, kind: ButtonKind = .primary, size: ButtonSize = .large, fill: Bool = true, busy: Bool = false, action: @escaping () -> Void) {
    self.init(kind, size: size, fill: fill, busy: busy, action: action) { Text(title) }
  }
}

/// A round button that holds one icon: back, close, send, the microphone.
public struct IconButton: View {
  public enum Look { case plain, surface, sun, forest }
  let systemName: String
  let label: String
  let look: Look
  let diameter: CGFloat
  let action: () -> Void

  public init(_ systemName: String, label: String, look: Look = .surface, diameter: CGFloat = Size.tap, action: @escaping () -> Void) {
    self.systemName = systemName; self.label = label; self.look = look; self.diameter = diameter; self.action = action
  }
  public var body: some View {
    Button {
      Haptic.tap()
      action()
    } label: {
      Image(systemName: systemName)
        .font(.system(size: diameter * 0.4, weight: .semibold))
        .foregroundStyle(look == .forest ? Palette.onForest : look == .sun ? Palette.forest : Palette.ink)
        .frame(width: diameter, height: diameter)
        .background(Circle().fill(look == .plain ? .clear : look == .surface ? Palette.surface : look == .sun ? Palette.sun : Palette.forest))
        .overlay(Circle().strokeBorder(look == .surface ? Palette.line : .clear, lineWidth: 1))
        .frame(minWidth: Size.tap, minHeight: Size.tap)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressScale())
    .accessibilityLabel(label)
  }
}

/// The plain pressed feel, for anything tappable that isn't a LoroButton: rows, cards, chips.
public struct PressScale: ButtonStyle {
  let amount: CGFloat
  public init(_ amount: CGFloat = 0.96) { self.amount = amount }
  public func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed ? amount : 1)
      .animation(Motion.press, value: configuration.isPressed)
  }
}

/// A small rounded choice: a filter, a suggestion, a language.
public struct Chip: View {
  let title: String
  let on: Bool
  let action: () -> Void
  public init(_ title: String, on: Bool = false, action: @escaping () -> Void) {
    self.title = title; self.on = on; self.action = action
  }
  public var body: some View {
    Button {
      Haptic.select()
      action()
    } label: {
      Text(title)
        .loroText(.caption, color: on ? Palette.forest : Palette.ink)
        .fontWeight(on ? .bold : .medium)
        .padding(.horizontal, Space.md)
        .frame(minHeight: Size.buttonCompact)
        .background(Capsule().fill(on ? Palette.sun : Palette.surface))
        .overlay(Capsule().strokeBorder(on ? .clear : Palette.line, lineWidth: 1))
        .frame(minHeight: Size.tap)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressScale())
    .accessibilityAddTraits(on ? .isSelected : [])
    .motion(Motion.quick, value: on)
  }
}
