import SwiftUI

// The bars: the bottom tabs, the top of a screen, the top of a set of questions.

public enum Tab: String, CaseIterable, Identifiable {
  case loro, invoices, projects, more
  public var id: String { rawValue }
  var icon: String {
    switch self {
    case .loro: "bubble.left.and.bubble.right"
    case .invoices: "doc.text"
    case .projects: "hammer"
    case .more: "square.grid.2x2"
    }
  }
  func title(_ es: Bool) -> String {
    switch self {
    case .loro: "Loro"
    case .invoices: es ? "Facturas" : "Invoices"
    case .projects: es ? "Proyectos" : "Projects"
    case .more: es ? "Más" : "More"
    }
  }
}

/// The bottom tabs: an icon and a word each, the current one filled.
public struct TabBar: View {
  @Binding var tab: Tab
  let es: Bool
  @Namespace private var ns
  public init(tab: Binding<Tab>, es: Bool = true) { self._tab = tab; self.es = es }
  public var body: some View {
    HStack(spacing: 0) {
      ForEach(Tab.allCases) { t in
        Button {
          guard tab != t else { return }
          Haptic.select()
          tab = t
        } label: {
          VStack(spacing: 3) {
            Image(systemName: t.icon)
              .symbolVariant(tab == t ? .fill : .none)
              .font(.system(size: 20, weight: .medium))
              .frame(height: 24)
            Text(t.title(es)).font(.loro(.caption)).fontWeight(tab == t ? .bold : .medium)
              .lineLimit(1).minimumScaleFactor(0.8)
          }
          .foregroundStyle(tab == t ? Palette.ink : Palette.muted)
          .frame(maxWidth: .infinity, minHeight: 52)
          .background {
            if tab == t {
              RoundedRectangle(cornerRadius: Radius.md, style: .continuous).fill(Palette.sunSoft)
                .matchedGeometryEffect(id: "tab", in: ns)
            }
          }
          .contentShape(Rectangle())
        }
        .buttonStyle(PressScale(0.94))
        .accessibilityAddTraits(tab == t ? .isSelected : [])
      }
    }
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.xs)
    .background(alignment: .top) {
      Palette.surface.ignoresSafeArea(edges: .bottom)
        .overlay(alignment: .top) { Rectangle().fill(Palette.line).frame(height: 1) }
    }
    .motion(Motion.quick, value: tab)
  }
}

/// The top of a main screen: its title on the left, up to two round buttons on the right.
public struct TopBar<Trailing: View>: View {
  let title: String
  let trailing: Trailing
  public init(_ title: String, @ViewBuilder trailing: () -> Trailing) { self.title = title; self.trailing = trailing() }
  public var body: some View {
    HStack(spacing: Space.xs) {
      Text(title).loroText(.title).lineLimit(1).minimumScaleFactor(0.7)
        .accessibilityAddTraits(.isHeader)
      Spacer(minLength: Space.xs)
      trailing
    }
    .padding(.horizontal, Space.screen)
    .frame(minHeight: 52)
  }
}

public extension TopBar where Trailing == EmptyView {
  init(_ title: String) { self.init(title) { EmptyView() } }
}

/// The top of a set of questions: back, how far along, and a quiet way out.
public struct WizardBar: View {
  let step: Int
  let of: Int
  let canGoBack: Bool
  let back: () -> Void
  let trailingTitle: String?
  let trailing: () -> Void
  public init(step: Int, of: Int, canGoBack: Bool, back: @escaping () -> Void, trailingTitle: String? = nil, trailing: @escaping () -> Void = {}) {
    self.step = step; self.of = of; self.canGoBack = canGoBack; self.back = back; self.trailingTitle = trailingTitle; self.trailing = trailing
  }
  public var body: some View {
    HStack(spacing: Space.sm) {
      IconButton("chevron.left", label: "Atrás", look: .plain, action: back)
        .opacity(canGoBack ? 1 : 0)
        .disabled(!canGoBack)
      StepProgress(step: step, of: of)
      if let trailingTitle {
        Button(trailingTitle, action: trailing)
          .buttonStyle(.loro(.quiet, size: .compact, fill: false))
      } else {
        Color.clear.frame(width: Size.tap, height: Size.tap)
      }
    }
    .padding(.horizontal, Space.sm)
  }
}
