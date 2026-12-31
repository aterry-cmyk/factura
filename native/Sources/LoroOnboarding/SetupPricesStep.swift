import LoroKit
import SwiftUI

// What the "¿Cuánto cobras?" step shows under its question: the common jobs for his trades with a
// price to fill in, a box to tell Loro his prices in a sentence, and a way to add one by hand.
// (The same idea as the "Mis precios" screen in LoroDocs, drawn again here with the setup's pieces:
// the two modules can't share views.)

struct SetupPricesStep: View {
  @Bindable var prices: SetupPricesModel
  let lang: Lang
  @FocusState private var telling: Bool

  var body: some View {
    let w = Words(lang)
    let listed = prices.lines.filter { $0.origin != .typed }
    let typed = prices.lines.filter { $0.origin == .typed }
    VStack(alignment: .leading, spacing: Space.lg) {
      if let e = prices.saveError { ErrorNote(e) }
      if prices.load == .loading {
        HStack(spacing: Space.sm) {
          ProgressView().tint(Palette.sunDeep)
          Text(w("Buscando trabajos comunes de tu oficio…", "Finding common jobs for your trade…"))
            .loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .transition(.opacity)
      }
      if !listed.isEmpty {
        VStack(alignment: .leading, spacing: Space.xs) {
          AsideHeading(w("Trabajos comunes", "Common jobs"), hint: w("Pon solo el precio de los que hagas.", "Just add the price for the ones you do."))
          guideButton
          VStack(spacing: 0) {
            ForEach(Array(listed.enumerated()), id: \.element.id) { index, line in
              if index > 0 { Rectangle().fill(Palette.line.opacity(0.7)).frame(height: 1).padding(.leading, Space.md) }
              VStack(alignment: .leading, spacing: 0) {
                SetupPriceRow(line: binding(line.id), lang: lang) { prices.remove(line.id) }
                // Loro's guide for this job and this unit. An amount tapped here goes in the box.
                if let guide = prices.guide(for: line) {
                  PriceGuideCell(guide: guide, unit: line.unit, state: prices.guideState, cents: SetupPrices.cents(line.price), lang: lang) {
                    prices.useGuide($0, line: line.id)
                  }
                  .padding(.horizontal, Space.md)
                  .padding(.bottom, Space.sm)
                }
              }
            }
          }
          .background(shape.fill(Palette.surface))
          .overlay(shape.strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
          .clipShape(shape)
        }
        .transition(.rise)
      }
      tell(w)
      // Without the common jobs (they didn't load), the guide is offered for what he adds by hand.
      if listed.isEmpty { guideButton }
      ForEach(typed) { line in
        SetupPriceEditor(line: binding(line.id), lang: lang, guide: prices.guide(for: line), state: prices.guideState, use: { prices.useGuide($0, line: line.id) }) { prices.remove(line.id) }
          .transition(.rise)
      }
      Button {
        Haptic.tap()
        prices.add()
      } label: {
        Label(w("Agregar un precio", "Add a price"), systemImage: "plus")
      }
      .buttonStyle(.loro(.quiet, size: .regular))
      if prices.showsGuideCaution {
        // Once any guide is on screen: what it is, and that the price is his.
        Text(GuideLogic.caution(lang))
          .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
          .transition(.opacity)
      }
    }
    .motion(Motion.quick, value: prices.guides)
    .motion(Motion.quick, value: prices.guideError)
    .motion(Motion.move, value: prices.lines.map(\.id))
    .motion(Motion.quick, value: prices.load)
    .motion(Motion.quick, value: prices.readError)
    .motion(Motion.quick, value: prices.saveError)
  }

  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }

  /// "Guía de precios de Loro": shown once a line has a job name; it rests when every line with a
  /// name has its guide. Why it didn't come, when it didn't, right under it.
  @ViewBuilder private var guideButton: some View {
    if prices.offersGuide {
      VStack(alignment: .leading, spacing: Space.xs) {
        GuideAskButton(GuideLogic.button(lang), busy: prices.guideBusy) {
          Task { await prices.askGuide(lang: lang) }
        }
        .disabled(!prices.canAskGuide)
        .opacity(prices.canAskGuide || prices.guideBusy ? 1 : 0.45)
        // A full finger tall, taking a text line's room.
        .padding(.vertical, -Space.xs)
        if let e = prices.guideError { ErrorNote(e).transition(.rise) }
      }
    }
  }

  /// "Dile a Loro tus precios": type or dictate (the keyboard's own microphone), then Leer.
  private func tell(_ w: Words) -> some View {
    let box = RoundedRectangle(cornerRadius: Radius.md, style: .continuous)
    return Card(.soft) {
      VStack(alignment: .leading, spacing: Space.sm) {
        VStack(alignment: .leading, spacing: 2) {
          Text(w("Dile a Loro tus precios", "Tell Loro your prices")).loroText(.heading)
            .lineLimit(1).minimumScaleFactor(0.8)
            .accessibilityAddTraits(.isHeader)
          Text(w("Escríbelos, o díctalos con el micrófono del teclado.", "Type them, or dictate with the keyboard's microphone."))
            .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        }
        ZStack(alignment: .topLeading) {
          // The example, drawn here so it is always quiet grey and gives the box its two lines.
          Text(w("Cobro 3 el pie de pintura interior y 65 la hora", "I charge 3 a foot for interior painting and 65 an hour"))
            .loroText(.body, color: Palette.muted.opacity(0.55))
            .fixedSize(horizontal: false, vertical: true)
            .opacity(prices.text.isEmpty ? 1 : 0)
            .allowsHitTesting(false).accessibilityHidden(true)
          TextField("", text: $prices.text, axis: .vertical)
            .textFieldStyle(.plain)
            .font(.loro(.body))
            .foregroundStyle(Palette.ink)
            .lineSpacing(3)
            .lineLimit(1...6)
            .focused($telling)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        .frame(minHeight: Size.field, alignment: .topLeading)
        .background(box.fill(Palette.surface))
        .overlay(box.strokeBorder(telling ? Palette.green : Palette.line, lineWidth: telling ? 2 : 1))
        .contentShape(Rectangle())
        .onTapGesture { telling = true }
        .accessibilityLabel(w("Tus precios, en tus palabras", "Your prices, in your words"))
        .disabled(prices.reading)
        if let e = prices.readError { ErrorNote(e) }
        // With nothing written yet, Leer puts the cursor in the box instead of sitting there grey.
        LoroButton(prices.reading ? w("Leyendo…", "Reading…") : w("Leer", "Read"), kind: .strong, size: .regular, busy: prices.reading) {
          if prices.canRead {
            telling = false
            Task { await prices.read(lang: lang) }
          } else {
            telling = true
          }
        }
      }
    }
    .motion(Motion.quick, value: telling)
  }

  private func binding(_ id: String) -> Binding<SetupPriceLine> {
    Binding(
      get: { prices.lines.first { $0.id == id } ?? SetupPriceLine(id: id) },
      set: { new in
        if let i = prices.lines.firstIndex(where: { $0.id == id }) { prices.lines[i] = new }
      })
  }
}

/// A job that already has its name and unit (a common job, or one Loro read): only the price to type.
struct SetupPriceRow: View {
  @Binding var line: SetupPriceLine
  let lang: Lang
  let remove: () -> Void

  var body: some View {
    let w = Words(lang)
    let bad = SetupPrices.badPrice(line)
    HStack(alignment: .center, spacing: Space.sm) {
      VStack(alignment: .leading, spacing: 2) {
        Text(line.description).loroText(.bodyStrong).lineLimit(3).multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        Text(line.unit.per(lang)).loroText(.caption, color: Palette.muted).lineLimit(1)
        if bad {
          Text(w("Pon un precio mayor que cero.", "Enter a price above zero.")).loroText(.caption, color: Palette.bad)
            .fixedSize(horizontal: false, vertical: true).transition(.rise)
        }
      }
      Spacer(minLength: Space.xs)
      SetupPriceBox(text: $line.price, label: "\(line.description), \(line.unit.per(lang))", bad: bad)
      // Only what Loro read can be taken off; the common jobs just stay empty.
      if line.origin == .read {
        IconButton("xmark", label: "\(w("Quitar", "Remove")): \(line.description)", look: .plain, diameter: 32, action: remove)
          .padding(.horizontal, -Space.xs)
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
    .motion(Motion.quick, value: bad)
  }
}

/// A price he is adding by hand: the job, what one unit is, and the price.
struct SetupPriceEditor: View {
  @Binding var line: SetupPriceLine
  let lang: Lang
  /// Loro's guide for this job and unit, when it was asked for.
  var guide: PriceGuideView?
  var state = ""
  var use: (Int) -> Void = { _ in }
  let remove: () -> Void

  var body: some View {
    let w = Words(lang)
    Card {
      VStack(alignment: .leading, spacing: Space.sm) {
        LoroField(w("Trabajo", "Job"), text: $line.description, placeholder: w("Pintura interior", "Interior painting"))
        LoroField(
          w("Precio ($)", "Price ($)"), text: Binding(get: { line.price }, set: { line.price = SetupPrices.cleanPrice($0) }), placeholder: "0.00", kind: .number,
          error: SetupPrices.badPrice(line) ? w("Pon un precio mayor que cero.", "Enter a price above zero.") : nil)
        VStack(alignment: .leading, spacing: 0) {
          Text(w("Se cobra por", "Charged per")).loroText(.caption, color: Palette.muted)
          Flow {
            ForEach(PriceUnit.allCases) { unit in
              Chip(unit.name(lang), on: line.unit == unit) { line.unit = unit }
            }
          }
        }
        if let guide {
          PriceGuideCell(guide: guide, unit: line.unit, state: state, cents: SetupPrices.cents(line.price), lang: lang, use: use)
        }
        LoroButton(w("Quitar", "Remove"), kind: .danger, size: .compact, fill: false, action: remove)
      }
    }
  }
}

/// "$" and a number, for a row that already says what the price is for.
struct SetupPriceBox: View {
  @Binding var text: String
  let label: String
  var bad = false
  @FocusState private var focused: Bool
  /// A control's own width, like a button's height: room for "$ 12500.00".
  @ScaledMetric(relativeTo: .body) private var width: CGFloat = 112

  var body: some View {
    HStack(spacing: Space.xxs) {
      Text("$").loroText(.bodyStrong, color: Palette.muted)
      TextField("", text: $text)
        .textFieldStyle(.plain)
        .font(.loro(.bodyStrong))
        .foregroundStyle(Palette.ink)
        .multilineTextAlignment(.trailing)
        .focused($focused)
        .priceKeyboard()
        .accessibilityLabel(label)
        // The example is drawn here, so it is always quiet grey and never reads as a typed price.
        .background(alignment: .trailing) {
          if text.isEmpty {
            Text("0.00").loroText(.body, color: Palette.muted.opacity(0.45)).lineLimit(1)
              .allowsHitTesting(false).accessibilityHidden(true)
          }
        }
    }
    .padding(.horizontal, Space.sm)
    .frame(width: width)
    .frame(minHeight: Size.tap)
    .background(shape.fill(Palette.surface))
    .overlay(shape.strokeBorder(bad ? Palette.bad : focused ? Palette.green : Palette.line, lineWidth: focused || bad ? 2 : 1))
    .contentShape(Rectangle())
    .onTapGesture { focused = true }
    .onChange(of: text) { _, new in
      let clean = SetupPrices.cleanPrice(new)
      if clean != new { text = clean }
    }
    .motion(Motion.quick, value: focused)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
}

extension View {
  /// The number pad with a decimal key (iPhone only).
  @ViewBuilder func priceKeyboard() -> some View {
    #if os(iOS)
    self.keyboardType(.decimalPad)
    #else
    self
    #endif
  }
}
