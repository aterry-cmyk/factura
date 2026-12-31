import SwiftUI

// Loro's price guide on screen, the same in the price list and on a document's line: the quiet
// way to ask, the line while he looks, and the guide itself with its amounts to tap.
// The words and the numbers come from `GuideLogic`; nothing here decides anything.

/// Loro's sparkle: what the website writes as "✦" before everything the guide says.
struct GuideMark: View {
  var color: Color = Palette.sunDeep
  var body: some View {
    Image(systemName: "sparkles").font(.system(size: 12, weight: .bold)).foregroundStyle(color).accessibilityHidden(true)
  }
}

/// "¿Cuánto cobrar?" / "Guía de precios de Loro": a quiet line of text, a full finger tall.
public struct GuideAskButton: View {
  let title: String
  let busy: Bool
  let action: () -> Void
  public init(_ title: String, busy: Bool = false, action: @escaping () -> Void) { self.title = title; self.busy = busy; self.action = action }
  public var body: some View {
    Button {
      Haptic.tap()
      action()
    } label: {
      HStack(spacing: Space.xxs + 2) {
        if busy { ProgressView().controlSize(.small).tint(Palette.sunDeep) } else { GuideMark() }
        Text(title).loroText(.caption, color: Palette.green).fontWeight(.semibold).lineLimit(1).minimumScaleFactor(0.8)
      }
      .frame(minWidth: Size.tap, minHeight: Size.tap, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(PressScale())
    .allowsHitTesting(!busy)
  }
}

/// One quiet sentence from the guide: he is looking, or he has no guide for this job.
public struct GuideLine: View {
  let text: String
  let busy: Bool
  public init(_ text: String, busy: Bool = false) { self.text = text; self.busy = busy }
  public var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xxs + 2) {
      if busy { ProgressView().controlSize(.small).tint(Palette.sunDeep) } else { GuideMark(color: Palette.muted) }
      Text(text).loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
    }
    .accessibilityElement(children: .combine)
  }
}

/// The guide for one job: what is typical (read first), what moves it, the amounts to tap, a word
/// when his own price is far off, and — on a document's line — the caution.
public struct GuideBlock: View {
  let lang: Lang
  let typical: String
  let more: String
  let amounts: [Int]
  let chosen: Int?
  let warning: String?
  let caution: String?
  let use: (Int) -> Void

  /// - Parameters:
  ///   - typical: "Lo típico: $2.50–$4.50 por pie² en MD."
  ///   - more: the note and his own number, or "".
  ///   - chosen: the price in the box now, in cents: the amount that matches it is marked.
  public init(lang: Lang, typical: String, more: String = "", amounts: [Int], chosen: Int? = nil, warning: String? = nil, caution: String? = nil, use: @escaping (Int) -> Void) {
    self.lang = lang; self.typical = typical; self.more = more; self.amounts = amounts; self.chosen = chosen; self.warning = warning; self.caution = caution; self.use = use
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(alignment: .firstTextBaseline, spacing: Space.xxs + 2) {
        GuideMark()
        (Text(typical).font(.loro(.bodyStrong)).foregroundStyle(Palette.ink)
          + Text(more.isEmpty ? "" : " \(more)").font(.loro(.support)).foregroundStyle(Palette.muted))
          .font(.loro(.support))
          .lineSpacing(TypeStyle.support.lineSpacing)
          .fixedSize(horizontal: false, vertical: true)
        Spacer(minLength: 0)
      }
      .accessibilityElement(children: .combine)
      GuideWrap {
        ForEach(amounts, id: \.self) { cents in
          Chip(GuideLogic.money(cents, lang), on: chosen == cents) { use(cents) }
            .accessibilityLabel(GuideLogic.use(cents, lang))
        }
      }
      if let warning {
        HStack(alignment: .firstTextBaseline, spacing: Space.xxs + 2) {
          Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.warn)
            .accessibilityHidden(true)
          Text(warning).loroText(.caption, color: Palette.warn).fixedSize(horizontal: false, vertical: true)
          Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
        .transition(.opacity)
      }
      if let caution {
        Text(caution).loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .motion(Motion.quick, value: warning)
    .motion(Motion.quick, value: chosen)
  }
}

/// Loro's guide under one line of a price list: he is looking, he has none for this job with
/// this unit, or the range with its amounts to tap and a word when the price in the box is far off.
public struct PriceGuideCell: View {
  let guide: PriceGuideView
  let unit: PriceUnit
  let state: String
  let cents: Int?
  let lang: Lang
  let use: (Int) -> Void

  /// - Parameters:
  ///   - state: his state, from the guide's answer ("MD"), or "".
  ///   - cents: the price in the box now, when it is one.
  public init(guide: PriceGuideView, unit: PriceUnit, state: String, cents: Int?, lang: Lang, use: @escaping (Int) -> Void) {
    self.guide = guide; self.unit = unit; self.state = state; self.cents = cents; self.lang = lang; self.use = use
  }

  public var body: some View {
    Group {
      switch guide {
      case .busy:
        GuideLine(GuideLogic.checking(lang), busy: true)
      case .none:
        GuideLine(GuideLogic.noneForUnit(lang))
      case .ok(let found, let yours):
        let words = GuideLogic.listWords(found, yours: yours, unit: unit, state: state, lang: lang)
        GuideBlock(
          lang: lang, typical: words.typical, more: words.more, amounts: GuideLogic.amounts(found), chosen: cents,
          warning: cents.flatMap { GuideLogic.warning($0, found, lang) }, use: use)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .transition(.opacity)
  }
}

/// Lays the amounts out in a row and wraps to the next when they don't fit (big amounts, a small phone).
struct GuideWrap: Layout {
  var spacing: CGFloat = Space.xs

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    arrange(width: proposal.width ?? .infinity, subviews).size
  }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (i, frame) in arrange(width: bounds.width, subviews).frames.enumerated() {
      subviews[i].place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: ProposedViewSize(frame.size))
    }
  }
  private func arrange(width: CGFloat, _ subviews: Subviews) -> (size: CGSize, frames: [CGRect]) {
    var frames: [CGRect] = []
    var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
    for view in subviews {
      let size = view.sizeThatFits(.unspecified)
      if x > 0, x + size.width > width {
        x = 0
        y += row
        row = 0
      }
      frames.append(CGRect(origin: CGPoint(x: x, y: y), size: size))
      x += size.width + spacing
      row = max(row, size.height)
      widest = max(widest, x - spacing)
    }
    return (CGSize(width: widest, height: y + row), frames)
  }
}
