import LoroKit
import SwiftUI

// Small pieces the documents screens share: the bar of a pushed screen, the search field, the
// two-way switch, rows in a group, the "nothing here" and "it failed" pages. All made from the
// design system's tokens; nothing here has a look of its own.

// MARK: The top of a pushed or modal screen

/// Back (or close), a title, and room for one thing on the right.
public struct PushedBar<Trailing: View>: View {
  public enum Leading { case back, close }
  let title: String
  let leading: Leading
  let lang: Lang
  let onBack: () -> Void
  let trailing: Trailing
  public init(_ title: String, leading: Leading = .back, lang: Lang = .es, onBack: @escaping () -> Void, @ViewBuilder trailing: () -> Trailing) {
    self.title = title; self.leading = leading; self.lang = lang; self.onBack = onBack; self.trailing = trailing()
  }
  public var body: some View {
    let w = Words(lang)
    HStack(spacing: Space.xs) {
      IconButton(leading == .back ? "chevron.left" : "xmark", label: leading == .back ? w("Atrás", "Back") : w("Cerrar", "Close"), look: .surface, action: onBack)
      // The title comes first: what sits on the right only takes the room it leaves.
      Text(title).loroText(.heading).lineLimit(1).minimumScaleFactor(0.7)
        .layoutPriority(1)
        .accessibilityAddTraits(.isHeader)
      Spacer(minLength: Space.xs)
      trailing
    }
    .padding(.leading, Space.sm)
    .padding(.trailing, Space.screen)
    .frame(minHeight: 52)
  }
}

public extension PushedBar where Trailing == EmptyView {
  init(_ title: String, leading: Leading = .back, lang: Lang = .es, onBack: @escaping () -> Void) {
    self.init(title, leading: leading, lang: lang, onBack: onBack) { EmptyView() }
  }
}

// MARK: Search

/// A search box in the same shape as `LoroField`, without a label over it.
struct SearchField: View {
  @Binding var text: String
  let placeholder: String
  let clearLabel: String
  @FocusState private var focused: Bool
  var body: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: "magnifyingglass").font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.muted)
      TextField(text: $text) { Text(placeholder).foregroundStyle(Palette.muted.opacity(0.8)) }
        .textFieldStyle(.plain)
        .font(.loro(.body))
        .foregroundStyle(Palette.ink)
        .focused($focused)
        .submitLabel(.search)
        .autocorrectionDisabled()
      if !text.isEmpty {
        Button {
          text = ""
        } label: {
          Image(systemName: "xmark.circle.fill").font(.system(size: 17, weight: .medium)).foregroundStyle(Palette.muted)
            .frame(width: Size.tap, height: Size.tap).contentShape(Rectangle())
        }
        .buttonStyle(PressScale())
        .accessibilityLabel(clearLabel)
      }
    }
    .padding(.leading, Space.md)
    .padding(.trailing, text.isEmpty ? Space.md : Space.xxs)
    .frame(minHeight: Size.field)
    .background(shape.fill(Palette.surface))
    .overlay(shape.strokeBorder(focused ? Palette.green : Palette.line, lineWidth: focused ? 2 : 1))
    .contentShape(Rectangle())
    .onTapGesture { focused = true }
    .motion(Motion.quick, value: focused)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
}

// MARK: A two-way switch

/// Equal segments in a soft track, the chosen one yellow (the same shape as the kind switch on the voice screen).
struct SegmentSwitch<Value: Hashable>: View {
  let options: [(value: Value, title: String)]
  @Binding var selection: Value
  /// Segments only as wide as their words (a small choice inside a row) instead of filling the width.
  var fitted = false
  @Namespace private var ns
  var body: some View {
    HStack(spacing: 0) {
      ForEach(options, id: \.value) { option in
        let on = option.value == selection
        Button {
          guard !on else { return }
          Haptic.select()
          selection = option.value
        } label: {
          Text(option.title)
            .loroText(.caption, color: on ? Palette.forest : Palette.muted)
            .fontWeight(on ? .bold : .medium)
            .lineLimit(1).minimumScaleFactor(0.8)
            .padding(.horizontal, fitted ? Space.sm : Space.xs)
            .frame(maxWidth: fitted ? nil : .infinity, minHeight: Size.buttonCompact)
            .background {
              if on { Capsule().fill(Palette.sun).matchedGeometryEffect(id: "on", in: ns) }
            }
            .frame(minHeight: Size.tap)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScale())
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
    .padding(.horizontal, Space.xxs)
    .background(Capsule().fill(Palette.surfaceSoft).frame(height: Size.buttonCompact + Space.xs))
    .fixedSize(horizontal: fitted, vertical: false)
    .motion(Motion.quick, value: selection)
  }
}

// MARK: Rows in a group

/// A run of rows on one surface, with a hairline between them.
struct RowGroup<Item: Identifiable, Row: View>: View {
  let items: [Item]
  @ViewBuilder let row: (Item) -> Row
  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
        if index > 0 {
          Rectangle().fill(Palette.line.opacity(0.7)).frame(height: 1).padding(.leading, Space.md)
        }
        row(item)
      }
    }
    .background(shape.fill(Palette.surface))
    .overlay(shape.strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
    .clipShape(shape)
    .elevation(.card)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }
}

/// An SF Symbol in a soft rounded square, the way every settings row starts.
struct IconTile: View {
  enum Tint { case sun, green, neutral, bad }
  let systemName: String
  var tint: Tint = .neutral
  var body: some View {
    Image(systemName: systemName)
      .font(.system(size: 17, weight: .semibold))
      .foregroundStyle(fg)
      .frame(width: 36, height: 36)
      .background(RoundedRectangle(cornerRadius: Radius.sm, style: .continuous).fill(bg))
      .accessibilityHidden(true)
  }
  private var fg: Color {
    switch tint {
    case .sun: Palette.warn
    case .green: Palette.green
    case .neutral: Palette.muted
    case .bad: Palette.bad
    }
  }
  private var bg: Color {
    switch tint {
    case .sun: Palette.sunSoft
    case .green: Palette.greenSoft
    case .neutral: Palette.surfaceSoft
    case .bad: Palette.badSoft
    }
  }
}

/// One tappable row: an icon tile, a title, a line under it, and something at the end.
struct NavRow<End: View>: View {
  let icon: String
  var tint: IconTile.Tint = .neutral
  let title: String
  var detail: String = ""
  var titleColor: Color = Palette.ink
  var detailColor: Color = Palette.muted
  var busy: Bool = false
  var chevron: Bool = true
  let action: () -> Void
  @ViewBuilder var end: End

  var body: some View {
    Button {
      Haptic.tap()
      action()
    } label: {
      NavRowLabel(icon: icon, tint: tint, title: title, detail: detail, titleColor: titleColor, detailColor: detailColor, busy: busy, chevron: chevron) { end }
    }
    .buttonStyle(PressScale(0.98))
    .disabled(busy)
  }
}

extension NavRow where End == EmptyView {
  init(icon: String, tint: IconTile.Tint = .neutral, title: String, detail: String = "", titleColor: Color = Palette.ink, detailColor: Color = Palette.muted, busy: Bool = false, chevron: Bool = true, action: @escaping () -> Void) {
    self.init(icon: icon, tint: tint, title: title, detail: detail, titleColor: titleColor, detailColor: detailColor, busy: busy, chevron: chevron, action: action) { EmptyView() }
  }
}

/// What a row looks like, without the button around it (so a `ShareLink` can wear it too).
struct NavRowLabel<End: View>: View {
  let icon: String
  var tint: IconTile.Tint = .neutral
  let title: String
  var detail: String = ""
  var titleColor: Color = Palette.ink
  var detailColor: Color = Palette.muted
  var busy: Bool = false
  var chevron: Bool = true
  @ViewBuilder var end: End
  var body: some View {
    HStack(spacing: Space.sm) {
      IconTile(systemName: icon, tint: tint)
      VStack(alignment: .leading, spacing: 2) {
        Text(title).loroText(.bodyStrong, color: titleColor).lineLimit(1).minimumScaleFactor(0.8)
        if !detail.isEmpty {
          Text(detail).loroText(.caption, color: detailColor).lineLimit(2).multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
      Spacer(minLength: Space.xs)
      end
      if busy {
        ProgressView().controlSize(.small).tint(Palette.sunDeep)
      } else if chevron {
        Image(systemName: "chevron.right").font(.system(size: 13, weight: .bold)).foregroundStyle(Palette.muted.opacity(0.7))
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.xs)
    .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
    .contentShape(Rectangle())
  }
}

extension NavRowLabel where End == EmptyView {
  init(icon: String, tint: IconTile.Tint = .neutral, title: String, detail: String = "", titleColor: Color = Palette.ink, busy: Bool = false, chevron: Bool = true) {
    self.init(icon: icon, tint: tint, title: title, detail: detail, titleColor: titleColor, detailColor: Palette.muted, busy: busy, chevron: chevron) { EmptyView() }
  }
}

// MARK: A switch

/// On or off, drawn from Loro's own colours so it looks the same on every phone and in the dark.
/// It doesn't keep the value: it says which way it was flicked, and shows what it is given.
struct LoroSwitch: View {
  let on: Bool
  let label: String
  let change: (Bool) -> Void
  @Environment(\.isEnabled) private var enabled
  var body: some View {
    Button {
      Haptic.select()
      change(!on)
    } label: {
      Capsule().fill(on ? Palette.green : Palette.muted.opacity(0.4))
        .frame(width: 52, height: 32)
        .overlay(alignment: on ? .trailing : .leading) {
          Circle().fill(Palette.onForest).frame(width: 26, height: 26).padding(3)
        }
        .opacity(enabled ? 1 : 0.6)
        .frame(minWidth: Size.tap, minHeight: Size.tap)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressScale())
    .accessibilityLabel(label)
    .accessibilityAddTraits(.isToggle)
    .motion(Motion.quick, value: on)
  }
}

// MARK: Initials

/// A round badge with someone's initials.
struct InitialsBadge: View {
  enum Look { case soft, sun }
  let name: String
  var diameter: CGFloat = Size.tap
  var look: Look = .soft
  var body: some View {
    Text(DocsLogic.initials(name))
      .loroText(diameter >= 52 ? .heading : .bodyStrong, color: look == .sun ? Palette.forest : Palette.ink)
      .lineLimit(1).minimumScaleFactor(0.6)
      .frame(width: diameter, height: diameter)
      .background(Circle().fill(look == .sun ? Palette.sun : Palette.sunSoft))
      .accessibilityHidden(true)
  }
}

// MARK: Whole-page states

/// Loro, one sentence, and at most one thing to do: for an empty list or a failed load.
struct LoroNote: View {
  let mood: LoroMood
  let text: String
  var detail: String = ""
  var actionTitle: String?
  var actionKind: ButtonKind = .quiet
  /// A smaller Loro and less air, for a note under a search box or a row of filters.
  var small = false
  var frozenAt: Double?
  var action: () -> Void = {}
  @Environment(\.compact) private var compact
  var body: some View {
    VStack(spacing: small ? Space.sm : Space.md) {
      Mascot(mood, size: small ? (compact ? 72 : 96) : (compact ? 96 : 128), frozenAt: frozenAt)
      VStack(spacing: Space.xxs) {
        Text(text).loroText(.bodyStrong).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        if !detail.isEmpty {
          Text(detail).loroText(.support, color: Palette.muted).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        }
      }
      if let actionTitle {
        LoroButton(actionTitle, kind: actionKind, size: .regular, fill: false, action: action)
      }
    }
    .frame(maxWidth: .infinity)
    .padding(.horizontal, Space.md)
    .padding(.vertical, small ? (compact ? Space.xs : Space.md) : (compact ? Space.md : Space.xxl))
  }
}

/// The page's shape while it loads: never blank.
struct LoadingNote: View {
  let text: String
  var body: some View {
    VStack(spacing: Space.sm) {
      ProgressView().tint(Palette.sunDeep)
      Text(text).loroText(.support, color: Palette.muted)
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, Space.xxl)
  }
}

/// A sentence about what just happened, above the main button: sent, copied, or why not.
struct NoticeLine: View {
  enum Kind { case ok, warn, bad }
  let kind: Kind
  let text: String
  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
      Image(systemName: kind == .ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
        .font(.system(size: 14, weight: .semibold))
      Text(text).font(.loro(.caption)).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
    }
    .foregroundStyle(fg)
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.xs)
    .background(RoundedRectangle(cornerRadius: Radius.sm, style: .continuous).fill(bg))
    .accessibilityElement(children: .combine)
  }
  private var fg: Color { kind == .ok ? Palette.green : kind == .warn ? Palette.warn : Palette.bad }
  private var bg: Color { kind == .ok ? Palette.greenSoft : kind == .warn ? Palette.warnSoft : Palette.badSoft }
}

// MARK: Layout

/// Lays chips out in rows, wrapping to the next row when one is full.
struct FlowLayout: Layout {
  var spacing: CGFloat = Space.xs
  /// Centre each row instead of starting it at the leading edge.
  var centered = false
  /// The space between rows, when it isn't the same as between chips (chips already carry air).
  var lineSpacing: CGFloat?

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let a = arrange(width: proposal.width ?? .infinity, subviews: subviews)
    return CGSize(width: proposal.width ?? a.width, height: a.height)
  }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let a = arrange(width: bounds.width, subviews: subviews)
    for (i, p) in a.points.enumerated() {
      let shift = centered ? (bounds.width - a.rowWidths[a.rows[i]]) / 2 : 0
      subviews[i].place(at: CGPoint(x: bounds.minX + p.x + shift, y: bounds.minY + p.y), proposal: ProposedViewSize(width: a.sizes[i].width, height: a.sizes[i].height))
    }
  }
  private struct Arrangement { var points: [CGPoint] = []; var sizes: [CGSize] = []; var rows: [Int] = []; var rowWidths: [CGFloat] = []; var width: CGFloat = 0; var height: CGFloat = 0 }
  private func arrange(width: CGFloat, subviews: Subviews) -> Arrangement {
    var a = Arrangement()
    var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0
    for s in subviews {
      var size = s.sizeThatFits(.unspecified)
      if size.width > width { size = s.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
      if x > 0, x + size.width > width {
        a.rowWidths.append(x - spacing)
        x = 0
        y += rowHeight + (lineSpacing ?? spacing)
        rowHeight = 0
      }
      a.points.append(CGPoint(x: x, y: y))
      a.sizes.append(size)
      a.rows.append(a.rowWidths.count)
      x += size.width + spacing
      rowHeight = max(rowHeight, size.height)
      a.width = max(a.width, x - spacing)
    }
    if !subviews.isEmpty { a.rowWidths.append(x - spacing) }
    a.height = y + rowHeight
    return a
  }
}

extension View {
  /// Pulls the keyboard down as the list is dragged (iPhone only).
  @ViewBuilder func dismissesKeyboardOnScroll() -> some View {
    #if os(iOS)
    self.scrollDismissesKeyboard(.interactively)
    #else
    self
    #endif
  }
}
