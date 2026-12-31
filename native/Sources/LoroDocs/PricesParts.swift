import LoroKit
import SwiftUI

// The pieces of "Mis precios": the box where he tells Loro his prices, a line of the list, the
// same line open for editing, a common job with its price to fill in. All made from the design
// system's tokens and components.

// MARK: A small price field

/// "$" and a number, for a row that already says what the price is for.
struct PriceBox: View {
  @Binding var text: String
  let label: String
  var bad = false
  @FocusState private var focused: Bool
  /// Wide enough for "$ 12500.00" at the body size; a control's own width, like a button's height.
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
        // The example is drawn here, not by the system, so it is always quiet grey and never
        // reads as a price someone typed.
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
      let clean = PricesLogic.cleanPrice(new)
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

// MARK: Telling Loro

/// "Dile a Loro tus precios": a box to type or dictate into (the keyboard's own microphone), and
/// Leer. Loro sits beside the title, listening; he thinks while it's being read.
struct TellLoroBox: View {
  let w: Words
  @Binding var text: String
  let reading: Bool
  let canRead: Bool
  let error: String?
  /// Loro beside the title. Off when he is already on the page (the empty list).
  var badge = true
  var frozenAt: Double?
  let read: () -> Void
  @FocusState private var focused: Bool
  @Environment(\.compact) private var compact

  var body: some View {
    Card(.soft) {
      VStack(alignment: .leading, spacing: Space.sm) {
        HStack(alignment: .center, spacing: Space.sm) {
          if badge {
            MascotBadge(reading ? .thinking : error != nil ? .sorry : .attentive, diameter: compact ? 44 : 52, frozenAt: frozenAt)
          }
          VStack(alignment: .leading, spacing: 2) {
            Text(w("Dile a Loro tus precios", "Tell Loro your prices")).loroText(.heading)
              .lineLimit(1).minimumScaleFactor(0.8)
              .accessibilityAddTraits(.isHeader)
            // A short screen keeps the room for the list.
            if !compact {
              Text(w("Escríbelos, o díctalos con el micrófono del teclado.", "Type them, or dictate with the keyboard's microphone."))
                .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
            }
          }
        }
        ZStack(alignment: .topLeading) {
          // The example, drawn here so it is always quiet grey and gives the box its two lines.
          Text(w("Cobro 3 el pie de pintura interior y 65 la hora", "I charge 3 a foot for interior painting and 65 an hour"))
            .loroText(.body, color: Palette.muted.opacity(0.55))
            .fixedSize(horizontal: false, vertical: true)
            .opacity(text.isEmpty ? 1 : 0)
            .allowsHitTesting(false).accessibilityHidden(true)
          TextField("", text: $text, axis: .vertical)
            .textFieldStyle(.plain)
            .font(.loro(.body))
            .foregroundStyle(Palette.ink)
            .lineSpacing(3)
            .lineLimit(1...6)
            .focused($focused)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        .frame(minHeight: Size.field, alignment: .topLeading)
        .background(shape.fill(Palette.surface))
        .overlay(shape.strokeBorder(focused ? Palette.green : Palette.line, lineWidth: focused ? 2 : 1))
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
        .accessibilityLabel(w("Tus precios, en tus palabras", "Your prices, in your words"))
        .disabled(reading)
        if let error {
          NoticeLine(kind: .bad, text: error).transition(.rise)
        }
        // With nothing written yet, Leer puts the cursor in the box instead of sitting there grey.
        LoroButton(reading ? w("Leyendo…", "Reading…") : w("Leer", "Read"), kind: .strong, size: .regular, busy: reading) {
          if canRead {
            focused = false
            read()
          } else {
            focused = true
          }
        }
      }
    }
    .motion(Motion.quick, value: error)
    .motion(Motion.quick, value: focused)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
}

// MARK: A line of the list

/// One price as it reads: the job, then the price as the main thing with its unit under it.
struct PriceRow: View {
  let line: PriceLine
  let lang: Lang
  /// What it still needs, already decided by the model.
  let missing: [PricesLogic.Missing]
  let open: () -> Void

  var body: some View {
    let w = Words(lang)
    let name = PricesLogic.trimmed(line.description)
    let unsaved = PricesLogic.changed(line)
    Button {
      Haptic.tap()
      open()
    } label: {
      // Side by side while the job's name keeps a readable width; a big price ("$1,000,000.00" on
      // a small phone) goes under the name instead of squeezing it. The price is never cut.
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .center, spacing: Space.sm) {
          about(name, unsaved: unsaved, w)
            .frame(minWidth: 104, idealWidth: 104, maxWidth: .infinity, alignment: .leading)
          price(alignment: .trailing)
          pencil
        }
        VStack(alignment: .leading, spacing: Space.xs) {
          about(name, unsaved: unsaved, w)
          HStack(alignment: .center, spacing: Space.sm) {
            Spacer(minLength: 0)
            price(alignment: .trailing)
            pencil
          }
        }
      }
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.sm)
      .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(PressScale(0.98))
    .accessibilityLabel("\(name), \(PricesLogic.shownCents(line).map { Money.format($0, lang: lang) } ?? "") \(line.unit.per(lang))")
    .accessibilityHint(w("Cambiar", "Change"))
  }
}

extension PriceRow {
  private func about(_ name: String, unsaved: Bool, _ w: Words) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(name.isEmpty ? w("Sin nombre", "No name") : name)
        .loroText(.bodyStrong, color: name.isEmpty ? Palette.muted : Palette.ink)
        .lineLimit(4).multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
      if unsaved { StatusPill(w("Sin guardar", "Not saved"), tone: .wait) }
      ForEach(missing, id: \.self) { m in
        Text(m.message(lang)).loroText(.caption, color: Palette.bad).fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  private func price(alignment: HorizontalAlignment) -> some View {
    VStack(alignment: alignment, spacing: 0) {
      if let cents = PricesLogic.shownCents(line) {
        Text(Money.format(cents, lang: lang)).loroText(.heading).lineLimit(1).fixedSize()
      } else {
        Text("$ —").loroText(.heading, color: Palette.muted).lineLimit(1).fixedSize()
      }
      Text(line.unit.per(lang)).loroText(.caption, color: Palette.muted).lineLimit(1).fixedSize()
    }
  }

  private var pencil: some View {
    Image(systemName: "pencil").font(.system(size: 13, weight: .bold)).foregroundStyle(Palette.muted.opacity(0.7))
  }
}

/// The same line open: the job, the price on the number pad, what one unit is, and the way out.
struct PriceEditor: View {
  @Binding var line: PriceLine
  let lang: Lang
  let missing: [PricesLogic.Missing]
  let removing: Bool
  let remove: () -> Void
  let done: () -> Void

  var body: some View {
    let w = Words(lang)
    VStack(alignment: .leading, spacing: Space.sm) {
      LoroField(w("Trabajo", "Job"), text: $line.description, placeholder: w("Pintura interior", "Interior painting"),
                error: missing.contains(.description) ? PricesLogic.Missing.description.message(lang) : nil)
      LoroField(w("Precio ($)", "Price ($)"), text: price, placeholder: "0.00", kind: .number,
                error: missing.contains(.price) ? PricesLogic.Missing.price.message(lang) : nil)
      VStack(alignment: .leading, spacing: 0) {
        Text(w("Se cobra por", "Charged per")).loroText(.caption, color: Palette.muted)
        FlowLayout(spacing: Space.xs, lineSpacing: 0) {
          ForEach(PriceUnit.allCases) { unit in
            Chip(unit.name(lang), on: line.unit == unit) { line.unit = unit }
          }
        }
      }
      if let cents = line.cents {
        Text("\(Money.format(cents, lang: lang)) \(line.unit.per(lang))")
          .loroText(.support, color: Palette.muted).lineLimit(1).minimumScaleFactor(0.7)
      }
      HStack(spacing: Space.xs) {
        LoroButton(w("Quitar", "Remove"), kind: .danger, size: .compact, fill: false, busy: removing, action: remove)
        Spacer(minLength: Space.xs)
        LoroButton(w("Listo", "Done"), kind: .quiet, size: .compact, fill: false, action: done)
      }
    }
    .padding(Space.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.sunSoft.opacity(0.45))
  }

  private var price: Binding<String> {
    Binding(get: { line.price }, set: { line.price = PricesLogic.cleanPrice($0) })
  }
}

// MARK: A common job

/// A job most people in his trade charge for, with the unit already there: he only types the number.
struct StarterRow: View {
  let starter: PriceStarter
  let lang: Lang
  @Binding var price: String
  let problem: String?

  var body: some View {
    let w = Words(lang)
    let filled = PricesLogic.cents(price) != nil
    HStack(alignment: .center, spacing: Space.sm) {
      VStack(alignment: .leading, spacing: 2) {
        Text(starter.description).loroText(.bodyStrong).lineLimit(3).multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        // The trade and the unit on one line; on a narrow phone, the unit alone (it's what matters).
        ViewThatFits(in: .horizontal) {
          Text("\(PricesLogic.tradeName(starter.trade, lang)) · \(starter.unit.per(lang))").lineLimit(1)
          Text(starter.unit.per(lang)).lineLimit(1)
        }
        .loroText(.caption, color: Palette.muted)
        if filled { StatusPill(w("Sin guardar", "Not saved"), tone: .wait).padding(.top, 2).transition(.pop) }
        if let problem {
          Text(problem).loroText(.caption, color: Palette.bad).fixedSize(horizontal: false, vertical: true).transition(.rise)
        }
      }
      Spacer(minLength: Space.xs)
      PriceBox(text: $price, label: "\(starter.description), \(starter.unit.per(lang))", bad: problem != nil)
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
    .motion(Motion.quick, value: filled)
    .motion(Motion.quick, value: problem)
  }
}

// MARK: Loro's price guide

/// A group's heading with "Guía de precios de Loro" beside it (under it when the two don't fit).
/// The button shows once a line of the group has a job name; it rests when there is nothing left to ask.
struct GuideHeader: View {
  let title: String
  let lang: Lang
  let offers: Bool
  let busy: Bool
  let enabled: Bool
  let ask: () -> Void

  var body: some View {
    if offers {
      let button = GuideAskButton(GuideLogic.button(lang), busy: busy, action: ask)
        .disabled(!enabled)
        .opacity(enabled || busy ? 1 : 0.45)
        .fixedSize()
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .center, spacing: Space.sm) {
          SectionLabel(title).fixedSize()
          Spacer(minLength: Space.xs)
          button
        }
        VStack(alignment: .leading, spacing: 0) {
          SectionLabel(title)
          button.padding(.horizontal, Space.xxs)
        }
      }
      // The button is a full finger tall, but the heading keeps a heading's room.
      .padding(.vertical, -Space.xs)
      .motion(Motion.quick, value: enabled)
    } else {
      SectionLabel(title)
    }
  }
}
