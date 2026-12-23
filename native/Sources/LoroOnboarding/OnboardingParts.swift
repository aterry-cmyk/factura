import LoroKit
import SwiftUI

// Small pieces the sign-in, sign-up and setup screens share. Each is built from Loro's tokens and
// components; none of them is a new look.

/// Chips that wrap onto as many lines as they need.
struct Flow: Layout {
  var spacing: CGFloat = Space.xs
  var lineSpacing: CGFloat = 0

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let rows = arrange(width: proposal.width ?? .infinity, subviews: subviews)
    return CGSize(width: rows.map(\.width).max() ?? 0, height: rows.last.map { $0.y + $0.height } ?? 0)
  }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for row in arrange(width: bounds.width, subviews: subviews) {
      var x = bounds.minX
      for i in row.items {
        let size = subviews[i].sizeThatFits(.unspecified)
        subviews[i].place(at: CGPoint(x: x, y: bounds.minY + row.y), proposal: ProposedViewSize(width: min(size.width, bounds.width), height: size.height))
        x += min(size.width, bounds.width) + spacing
      }
    }
  }
  private struct Row { var items: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0; var y: CGFloat = 0 }
  private func arrange(width: CGFloat, subviews: Subviews) -> [Row] {
    var rows: [Row] = []
    var row = Row()
    for i in subviews.indices {
      let size = subviews[i].sizeThatFits(.unspecified)
      let w = min(size.width, width)
      if !row.items.isEmpty, row.width + spacing + w > width {
        rows.append(row)
        row = Row(y: row.y + row.height + lineSpacing)
      }
      row.width += (row.items.isEmpty ? 0 : spacing) + w
      row.height = max(row.height, size.height)
      row.items.append(i)
    }
    if !row.items.isEmpty { rows.append(row) }
    return rows
  }
}

/// A sentence about something that went wrong, when it doesn't belong under one field.
struct ErrorNote: View {
  let lines: [String]
  init(_ text: String) { lines = [text] }
  init(lines: [String]) { self.lines = lines }
  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
      Image(systemName: "exclamationmark.circle.fill")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Palette.bad)
      VStack(alignment: .leading, spacing: Space.xxs) {
        ForEach(lines, id: \.self) { Text($0).loroText(.support, color: Palette.bad).fixedSize(horizontal: false, vertical: true) }
      }
      Spacer(minLength: 0)
    }
    .padding(Space.sm)
    .background(RoundedRectangle(cornerRadius: Radius.md, style: .continuous).fill(Palette.badSoft))
    .accessibilityElement(children: .combine)
    .transition(.rise)
  }
}

/// The line under a group of choices when one is still missing.
struct IssueLine: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Label(text, systemImage: "exclamationmark.circle.fill")
      .loroText(.caption, color: Palette.bad)
      .fixedSize(horizontal: false, vertical: true)
      .transition(.rise)
  }
}

/// A second question inside a step: its line, and a quieter line of help.
struct AsideHeading: View {
  let title: String
  let hint: String?
  init(_ title: String, hint: String? = nil) { self.title = title; self.hint = hint }
  var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(title).loroText(.heading).fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
      if let hint { Text(hint).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true) }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// The top of a screen that isn't a set of questions: just the way back, where WizardBar puts it.
struct BackBar: View {
  let label: String
  let action: () -> Void
  var body: some View {
    HStack {
      IconButton("chevron.left", label: label, look: .plain, action: action)
      Spacer()
    }
    .padding(.horizontal, Space.sm)
  }
}

/// Two answers side by side: yes or no.
struct PairChoice: View {
  let first: String
  let second: String
  /// 0, 1, or nil when nothing is chosen yet.
  let chosen: Int?
  let pick: (Int) -> Void
  var body: some View {
    HStack(spacing: Space.xs) {
      ChoiceRow(first, on: chosen == 0) { pick(0) }
      ChoiceRow(second, on: chosen == 1) { pick(1) }
    }
  }
}

/// Looks like a field, opens a list: the state, the country.
struct SelectRow: View {
  let label: String
  let value: String?
  let placeholder: String
  let error: String?
  let action: () -> Void
  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(label).loroText(.caption, color: Palette.muted)
      Button {
        Haptic.tap()
        action()
      } label: {
        HStack(spacing: Space.xs) {
          Text(value ?? placeholder)
            .loroText(.body, color: value == nil ? Palette.muted.opacity(0.7) : Palette.ink)
            .lineLimit(1).minimumScaleFactor(0.8)
          Spacer(minLength: Space.xs)
          Image(systemName: "chevron.down")
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(Palette.muted)
        }
        .padding(.horizontal, Space.md)
        .frame(minHeight: Size.field)
        .background(shape.fill(Palette.surface))
        .overlay(shape.strokeBorder(error != nil ? Palette.bad : Palette.line, lineWidth: error != nil ? 2 : 1))
        .contentShape(Rectangle())
      }
      .buttonStyle(PressScale(0.98))
      .accessibilityLabel(label)
      .accessibilityValue(value ?? placeholder)
      if let error { IssueLine(error) }
    }
    .motion(Motion.quick, value: error)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
}

/// The list a SelectRow opens, as a sheet: a title, a search box when the list is long, and the choices.
public struct OptionSheet: View {
  let title: String
  let options: [Place]
  let chosen: String
  let lang: Lang
  let searchable: Bool
  let pick: (Place) -> Void
  let close: () -> Void
  @State private var query: String

  public init(title: String, options: [Place], chosen: String, lang: Lang, searchable: Bool = false, query: String = "", pick: @escaping (Place) -> Void, close: @escaping () -> Void) {
    self.title = title; self.options = options; self.chosen = chosen; self.lang = lang; self.searchable = searchable; self.pick = pick; self.close = close
    self._query = State(initialValue: query)
  }

  public var body: some View {
    let w = Words(lang)
    let shown = searchable ? Places.search(options, query, lang: lang) : options
    Screen {
      VStack(spacing: 0) {
        HStack(spacing: Space.xs) {
          Text(title).loroText(.title).lineLimit(2).minimumScaleFactor(0.7)
            .accessibilityAddTraits(.isHeader)
          Spacer(minLength: Space.xs)
          IconButton("xmark", label: w("Cerrar", "Close"), action: close)
        }
        .padding(.horizontal, Space.screen)
        .padding(.top, Space.md)
        .padding(.bottom, Space.sm)
        if searchable {
          LoroField(w("Buscar", "Search"), text: $query, placeholder: w("Maryland, Texas…", "Maryland, Texas…"))
            .padding(.horizontal, Space.screen)
            .padding(.bottom, Space.sm)
        }
        ScrollViewReader { proxy in
        ScrollView {
          LazyVStack(spacing: Space.xs) {
            ForEach(shown) { place in
              ChoiceRow(place.name(lang), on: place.code == chosen) { pick(place) }
                .id(place.code)
            }
            if shown.isEmpty {
              Text(w("No encuentro ese estado. Revisa cómo se escribe.", "I can't find that state. Check the spelling."))
                .loroText(.support, color: Palette.muted)
                .multilineTextAlignment(.center)
                .padding(.vertical, Space.xl)
            }
          }
          .padding(.horizontal, Space.screen)
          .padding(.bottom, Space.xl)
        }
        .scrollBounceBehavior(.basedOnSize)
        // Open on the one already chosen, so it isn't lost far down the list.
        .onAppear { if !chosen.isEmpty, query.isEmpty { proxy.scrollTo(chosen, anchor: .center) } }
        }
      }
    }
  }
}

/// Shows one step at a time and slides between them: forward from the right, back from the left.
/// The direction is set one beat before the step changes, so the step that leaves goes the right way too.
struct StepStage<Step: Hashable, Content: View>: View {
  let step: Step
  let index: (Step) -> Int
  let content: (Step) -> Content
  @State private var shown: Step
  @State private var forward = true
  @Environment(\.accessibilityReduceMotion) private var reduce

  init(step: Step, index: @escaping (Step) -> Int, @ViewBuilder content: @escaping (Step) -> Content) {
    self.step = step; self.index = index; self.content = content
    self._shown = State(initialValue: step)
  }

  var body: some View {
    ZStack {
      content(shown)
        .id(shown)
        .transition(forward ? .step : .stepBack)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onChange(of: step) { old, new in
      forward = index(new) >= index(old)
      Task { @MainActor in
        if reduce { shown = new } else { withAnimation(Motion.move) { shown = new } }
      }
    }
  }
}

/// A screen with Loro large in the middle, one big line, a few words and the way forward: the hello
/// and the "all set" of the setup, the "invite only" of sign-up. The words sit in the middle of the
/// room that's left and scroll if they ever need more; the buttons stay at the bottom.
struct BigMoment<Extra: View, Actions: View>: View {
  let mood: LoroMood
  let title: String
  var style: TypeStyle = .display
  let text: String
  let frozenAt: Double?
  let extra: Extra
  let actions: Actions
  @Environment(\.compact) private var compact

  init(mood: LoroMood, title: String, style: TypeStyle = .display, text: String, frozenAt: Double?, @ViewBuilder extra: () -> Extra, @ViewBuilder actions: () -> Actions) {
    self.mood = mood; self.title = title; self.style = style; self.text = text; self.frozenAt = frozenAt; self.extra = extra(); self.actions = actions()
  }

  var body: some View {
    // The one place the height is needed: to centre short content and still let long content scroll.
    GeometryReader { geo in
      ScrollView {
        VStack(spacing: compact ? Space.md : Space.xl) {
          MascotBadge(mood, diameter: compact ? 112 : 176, frozenAt: frozenAt)
          VStack(spacing: Space.xs) {
            Text(title).loroText(style).multilineTextAlignment(.center)
              .fixedSize(horizontal: false, vertical: true)
              .accessibilityAddTraits(.isHeader)
            Text(text).loroText(.body, color: Palette.muted).multilineTextAlignment(.center)
              .fixedSize(horizontal: false, vertical: true)
          }
          extra
        }
        .padding(.horizontal, Space.xl)
        .padding(.vertical, Space.md)
        .frame(maxWidth: .infinity, minHeight: geo.size.height)
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      VStack(spacing: Space.sm) { actions }
        .padding(.horizontal, Space.screen)
        .padding(.vertical, Space.sm)
        .background(Palette.page)
    }
  }
}

extension View {
  /// For a field that takes a web address: the keyboard with "/" and ".com", and no capital letters
  /// (a payment link must start with a lowercase "https://").
  @ViewBuilder func webAddressInput() -> some View {
    #if os(iOS)
    self.keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
    #else
    self
    #endif
  }
}
