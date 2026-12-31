import LoroKit
import SwiftUI

// The main screen: everything Loro wrote, on one page to check and fix. What he said at the top,
// the client, each line with its price, the totals, and the details in plain words (changed in a
// sheet). The one button at the bottom saves it — and says why it can't yet.

public struct ReviewView: View {
  /// A place on the page, for opening it part-way down (pictures, coming back from a sheet).
  public enum Anchor: Hashable, Sendable { case top, client, address, lines, linesEnd, totals, details }

  let model: CreateModel
  let frozenAt: Double?
  let startAt: Anchor
  let onClose: () -> Void
  let onSaved: (String) -> Void

  public init(model: CreateModel, frozenAt: Double? = nil, startAt: Anchor = .top, onClose: @escaping () -> Void = {}, onSaved: @escaping (String) -> Void = { _ in }) {
    self.model = model; self.frozenAt = frozenAt; self.startAt = startAt; self.onClose = onClose; self.onSaved = onSaved
  }

  public var body: some View {
    Screen {
      ReviewPage(model: model, frozenAt: frozenAt, startAt: startAt, onClose: onClose, onSaved: onSaved)
    }
  }
}

/// The page itself, inside `Screen` so it can read `compact`.
private struct ReviewPage: View {
  @Bindable var model: CreateModel
  let frozenAt: Double?
  let startAt: ReviewView.Anchor
  let onClose: () -> Void
  let onSaved: (String) -> Void
  @Environment(\.compact) private var compact
  @State private var shown = false
  @State private var companyOpen = false
  @State private var termsOpen = false

  private var t: CreateText { CreateText(model.lang) }
  private var lang: Lang { model.lang }
  private var visible: Bool { shown || frozenAt != nil }
  private var saved: Bool { model.savedId != nil }
  private var unconfirmed: Bool { model.draft.lines.contains(where: \.needsConfirm) }

  var body: some View {
    let problems = model.problems
    VStack(spacing: 0) {
      CreateTop(lang: lang, close: onClose) {
        if let editing = model.editing {
          // A saved document keeps its kind: its name and number stand where the switch would.
          Text(t.editTitle(model.draft.kind, number: editing.number)).loroText(.heading).lineLimit(1).minimumScaleFactor(0.7)
            .accessibilityAddTraits(.isHeader)
          Spacer(minLength: 0)
        } else {
          KindSwitch(kind: model.draft.kind, lang: lang) { model.setKind($0) }
        }
      }
      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: Space.lg) {
            loroMessage.padding(.top, Space.xs).id(ReviewView.Anchor.top)
            client(problems).id(ReviewView.Anchor.client)
            lines(problems).id(ReviewView.Anchor.lines)
            totals.id(ReviewView.Anchor.totals)
            details(problems).id(ReviewView.Anchor.details)
          }
          .padding(.horizontal, Space.screen)
          .padding(.bottom, Space.xl)
        }
        .scrollBounceBehavior(.basedOnSize)
        .dragDismissesKeyboard()
        .onAppear {
          // The end of the lines is shown mid-page: the foot of the last line (where its guide is) above it.
          if startAt != .top { proxy.scrollTo(startAt, anchor: startAt == .linesEnd ? .center : .top) }
        }
        .onChange(of: saved) { _, now in
          if now { withAnimation(Motion.move) { proxy.scrollTo(ReviewView.Anchor.top, anchor: .top) } }
        }
      }
    }
    .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar(problems) }
    .onAppear { shown = true }
    // A client already on the page (a saved document) may have an address of their own to offer.
    .task { await model.lookUpClientAddress() }
    .onChange(of: model.draft) { _, _ in model.clearSaveErrors() }
    .onChange(of: model.draft.customer.name) { _, _ in model.customerNameChanged() }
    .sheet(isPresented: $termsOpen) {
      TermsSheet(model: model, onDone: { termsOpen = false })
    }
    .motion(Motion.move, value: model.draft.lines.map(\.id))
    .motion(Motion.quick, value: unconfirmed)
    .motion(Motion.move, value: model.saveErrors)
    .motion(Motion.move, value: saved)
    .motion(Motion.quick, value: model.priceSaves)
    .motion(Motion.quick, value: model.lineGuides)
    .motion(Motion.move, value: model.addressOffer)
  }

  // MARK: Loro

  private var mood: LoroMood {
    if saved { return .celebrating }
    if !model.saveErrors.isEmpty { return .sorry }
    return unconfirmed ? .curious : .attentive
  }

  private var loroMessage: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      LoroSays(mood, frozenAt: frozenAt) {
        if saved {
          Text(model.editing == nil ? t.saved(model.draft.kind) : t.savedChanges(model.draft.kind)).loroText(.bodyStrong).fixedSize(horizontal: false, vertical: true)
        } else if let editing = model.editing {
          Text(t.editHello(model.draft.kind, sent: editing.wasSent)).loroText(.body).fixedSize(horizontal: false, vertical: true)
        } else if model.summary.isEmpty {
          Text(t.byHandHello).loroText(.body).fixedSize(horizontal: false, vertical: true)
        } else {
          FoldingSummary(text: model.summary, animated: frozenAt == nil, lang: lang)
        }
      }
      if !model.draft.transcript.isEmpty {
        Text("\(t.heard): “\(model.draft.transcript)”")
          .loroText(.caption, color: Palette.muted)
          .lineLimit(3)
          .padding(.horizontal, Space.xxs)
      }
    }
    .arrives(0, shown: visible)
  }

  // MARK: Client

  private func client(_ problems: CreateRules.Problems) -> some View {
    let c = model.draft.customer
    let open = companyOpen || !c.company.isEmpty
    return VStack(alignment: .leading, spacing: Space.sm) {
      SectionLabel(t.client)
      LongField(t.customerName, text: $model.draft.customer.name, placeholder: t.w("Juan Pérez", "Juan Pérez"), lines: 1...3, typing: .words)
      if !model.visibleSuggestions.isEmpty {
        Flow {
          ForEach(model.visibleSuggestions, id: \.self) { s in
            Chip(s.company.isEmpty ? s.name : "\(s.name) · \(s.company)") {
              model.pick(s)
            }
          }
        }
        .transition(.rise)
      }
      // The cell and the email are always here, never folded away: they are how it gets sent.
      LoroField(t.customerPhone, text: $model.draft.customer.phone, placeholder: "(301) 555-0100", kind: .phone, error: c.phone.isEmpty ? nil : problems.sentence("customer.phone"))
      LongField(t.customerEmail, text: $model.draft.customer.email, placeholder: t.w("correo@ejemplo.com", "name@example.com"), lines: 1...3, typing: .email, error: c.email.isEmpty ? nil : problems.sentence("customer.email"))
      Label(t.contactHint(model.draft.kind), systemImage: "paperplane")
        .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.xxs)
      jobAddress.id(ReviewView.Anchor.address)
      if open {
        LongField(t.customerCompany, text: $model.draft.customer.company, lines: 1...3, typing: .words)
      } else {
        LoroButton(.quiet, size: .compact, fill: false) {
          companyOpen = true
        } label: {
          Label(t.addCompany, systemImage: "plus")
        }
      }
    }
    .arrives(1, shown: visible)
    .motion(Motion.move, value: open)
    .motion(Motion.move, value: model.visibleSuggestions)
  }

  /// Where the work is done: said, typed, or the client's own address in one tap. Optional.
  private var jobAddress: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      LongField(
        t.jobAddress, text: Binding(get: { model.draft.jobAddress }, set: { model.draft.jobAddress = CreateRules.typedAddress($0) }),
        lines: 1...6, typing: .words)
      Label(t.jobAddressHint(model.draft.kind), systemImage: "mappin.and.ellipse")
        .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.xxs)
      if let offer = model.addressOffer {
        let box = RoundedRectangle(cornerRadius: Radius.md, style: .continuous)
        Button {
          Haptic.select()
          model.useClientAddress()
        } label: {
          HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
            Image(systemName: "arrow.turn.left.up").font(.system(size: 13, weight: .bold)).foregroundStyle(Palette.green)
              .accessibilityHidden(true)
            Text(t.jobAddressUse(offer.name, offer.address))
              .loroText(.caption, color: Palette.ink).fontWeight(.semibold)
              .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
          }
          .padding(.horizontal, Space.md)
          .padding(.vertical, Space.sm)
          .frame(maxWidth: .infinity, minHeight: Size.tap, alignment: .leading)
          .background(box.fill(Palette.surface))
          .overlay(box.strokeBorder(Palette.line, lineWidth: 1))
          .contentShape(Rectangle())
        }
        .buttonStyle(PressScale(0.98))
        .transition(.rise)
      }
    }
  }

  // MARK: Lines

  private func lines(_ problems: CreateRules.Problems) -> some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      SectionLabel(t.reviewItems)
      ForEach(Array(model.draft.lines.enumerated()), id: \.element.id) { n, line in
        LineCard(
          line: binding(line.id), number: n + 1, lang: lang,
          setPrice: { model.draft.setPrice(line.id, $0) },
          setConfirmed: { model.draft.setConfirmed(line.id, $0) },
          remove: { model.draft.removeLine(line.id) },
          canSavePrice: CreateRules.myPriceDraft(line) != nil,
          priceSave: model.priceSave(for: line),
          savePrice: { Task { await model.saveAsMyPrice(line.id) } },
          offersGuide: model.offersGuide(line),
          guide: model.lineGuide(for: line),
          askGuide: { Task { await model.askLineGuide(line.id) } },
          useGuide: { model.useGuide(line.id, cents: $0) })
          .arrives(2 + n, shown: visible)
          .transition(.rise)
      }
      LoroButton(.quiet, size: .regular) {
        model.draft.addLine()
      } label: {
        Label(t.addItem, systemImage: "plus")
      }
      .id(ReviewView.Anchor.linesEnd)
      .arrives(2 + model.draft.lines.count, shown: visible)
    }
  }

  private func binding(_ id: UUID) -> Binding<CreateDraft.Line> {
    Binding(
      get: { model.draft.lines.first { $0.id == id } ?? CreateDraft.Line(id: id) },
      set: { new in
        if let i = model.draft.lines.firstIndex(where: { $0.id == id }) { model.draft.lines[i] = new }
      })
  }

  // MARK: Totals

  private var totals: some View {
    let sums = model.draft.totals
    return Card {
      VStack(spacing: Space.xs) {
        moneyRow(t.subtotal, sums.subtotalCents)
        if model.draft.taxEnabled {
          let rate = model.draft.rate
          moneyRow(rate > 0 ? "\(t.tax) (\(CreateRules.numberText(rate))%)" : t.tax, sums.taxCents)
        }
        Rectangle().fill(Palette.line).frame(height: 1).padding(.vertical, Space.xxs)
        HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
          Text(t.total).loroText(.heading)
          Spacer(minLength: Space.xs)
          Text(Money.format(sums.totalCents, lang: lang))
            .loroText(.figure)
            .lineLimit(1).minimumScaleFactor(0.5)
            .contentTransition(.numericText())
            .layoutPriority(1)
        }
      }
    }
    .accessibilityElement(children: .combine)
    .motion(Motion.quick, value: sums.totalCents)
  }

  private func moneyRow(_ label: String, _ cents: Int) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Text(label).loroText(.support, color: Palette.muted).lineLimit(1).minimumScaleFactor(0.8)
      Spacer(minLength: Space.xs)
      Text(Money.format(cents, lang: lang)).loroText(.bodyStrong).lineLimit(1).minimumScaleFactor(0.6).layoutPriority(1)
    }
  }

  // MARK: Details

  private func details(_ problems: CreateRules.Problems) -> some View {
    Card {
      VStack(alignment: .leading, spacing: Space.sm) {
        HStack(spacing: Space.xs) {
          Text(t.details).loroText(.heading)
          Spacer(minLength: Space.xs)
          LoroButton(t.change, kind: .quiet, size: .compact, fill: false) { termsOpen = true }
        }
        VStack(alignment: .leading, spacing: Space.xs) {
          ForEach(model.terms) { term in
            HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
              Image(systemName: icon(term.kind))
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Palette.sunDeep)
                .frame(width: 20)
              Text(term.text).loroText(.support)
                .lineLimit(term.kind == .notes ? 3 : nil)
                .fixedSize(horizontal: false, vertical: true)
            }
          }
        }
        if problems.inTerms { Note(problems.termsSentences, tone: .bad) }
      }
    }
  }

  private func icon(_ kind: CreateRules.Term.Kind) -> String {
    switch kind {
    case .due: "calendar"
    case .reminders: "bell"
    case .tax: "percent"
    case .lateFee: "clock"
    case .pay: "creditcard"
    case .language: "globe"
    case .notes: "note.text"
    }
  }

  // MARK: The button

  private func bottomBar(_ problems: CreateRules.Problems) -> some View {
    VStack(spacing: Space.xs) {
      if !model.saveErrors.isEmpty {
        Note(Array(model.saveErrors.prefix(3)), tone: .bad).transition(.rise)
      } else if !saved, model.editing != nil, problems.isEmpty, !model.changed {
        Text(t.nothingChanged)
          .loroText(.caption, color: Palette.muted)
          .multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity)
          .transition(.opacity)
      } else if !saved, let reason = problems.reason {
        Text(reason)
          .loroText(.caption, color: problems.unconfirmed && reason == t.confirmAll ? Palette.warn : Palette.muted)
          .multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity)
          .transition(.opacity)
      }
      LoroButton(buttonTitle, busy: model.saving, action: save)
        .disabled(!model.canContinue)
    }
    .padding(.horizontal, Space.screen)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.sm)
    .background(alignment: .top) {
      Palette.page.ignoresSafeArea(edges: .bottom)
        .overlay(alignment: .top) { Rectangle().fill(Palette.line).frame(height: 1) }
    }
    .motion(Motion.quick, value: problems.reason)
  }

  private var buttonTitle: String {
    if model.editing != nil { return model.saving ? t.savingChanges : saved ? t.changesSaved : t.saveChanges }
    return model.saving ? t.creating : saved ? t.created(model.draft.kind) : t.create(model.draft.kind)
  }

  private func save() {
    Task {
      switch await model.save() {
      case .success(let id):
        Haptic.success()
        // A beat to see Loro celebrate, then on to the document.
        try? await Task.sleep(nanoseconds: 1_100_000_000)
        onSaved(id)
      case .failure:
        Haptic.error()
      }
    }
  }
}

// MARK: What Loro said

/// Loro's summary, a word at a time. A long one (many lines, long names) folds after a few lines
/// so the page under it stays within reach; "Ver todo" opens it.
private struct FoldingSummary: View {
  let text: String
  let animated: Bool
  let lang: Lang
  @State private var open = false
  @State private var natural: CGFloat = 0
  @ScaledMetric(relativeTo: .body) private var lineHeight: CGFloat = 25
  @Environment(\.compact) private var compact
  private var lines: CGFloat { compact ? 5 : 7 }

  var body: some View {
    let limit = lineHeight * lines
    let folds = natural > limit + lineHeight
    let folded = folds && !open
    VStack(alignment: .leading, spacing: 0) {
      WordsAppearing(text: text, animated: animated)
        .background(GeometryReader { g in Color.clear.preference(key: SummaryHeight.self, value: g.size.height) })
        .frame(maxHeight: folded ? limit : nil, alignment: .top)
        .clipped()
        .mask {
          // Fades out at the fold, so it reads as "there's more".
          LinearGradient(
            stops: [.init(color: Palette.forest, location: folded ? 0.72 : 1), .init(color: Palette.forest.opacity(folded ? 0 : 1), location: 1)],
            startPoint: .top, endPoint: .bottom)
        }
      if folds {
        Button {
          Haptic.select()
          open.toggle()
        } label: {
          Text(open ? Words(lang)("Ver menos", "Show less") : Words(lang)("Ver todo", "Show all"))
            .loroText(.caption, color: Palette.green).fontWeight(.semibold)
            .frame(minWidth: Size.tap, minHeight: Size.tap, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScale())
        .padding(.bottom, -Space.xs)
      }
    }
    .onPreferenceChange(SummaryHeight.self) { natural = $0 }
    .motion(Motion.move, value: open)
  }
}

private struct SummaryHeight: PreferenceKey {
  static let defaultValue: CGFloat = 0
  static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

// MARK: One line

private struct LineCard: View {
  @Binding var line: CreateDraft.Line
  let number: Int
  let lang: Lang
  let setPrice: (String) -> Void
  let setConfirmed: (Bool) -> Void
  let remove: () -> Void
  /// The line's price is his and complete: it can go into "Mis precios".
  var canSavePrice = false
  var priceSave: PriceSave.State?
  var savePrice: () -> Void = {}
  /// The line has enough of a description to ask Loro what is typical for it.
  var offersGuide = false
  /// Where that question stands; nil while nothing was asked.
  var guide: LineGuide.State?
  var askGuide: () -> Void = {}
  var useGuide: (Int) -> Void = { _ in }

  private var t: CreateText { CreateText(lang) }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs + 2) {
      HStack(spacing: Space.xs) {
        switch line.source {
        case .suggested: StatusPill(t.suggested, tone: .wait)
        case .catalog: StatusPill(t.fromBefore, tone: .neutral)
        default: Text(t.item(number)).loroText(.caption, color: Palette.muted).fontWeight(.semibold)
        }
        Spacer(minLength: 0)
        IconButton("trash", label: "\(t.remove): \(line.description)", look: .plain, diameter: 36, action: remove)
          .padding(.trailing, -Space.xs)
      }
      .frame(minHeight: Size.tap)
      .padding(.vertical, -Space.xs)
      LongField(text: $line.description, placeholder: t.description, lines: 1...4)
      // The sentences his client reads under the title. Shown when Loro wrote some, or to add them.
      LongField(text: $line.detail, placeholder: t.itemDetail, lines: 1...6)
      HStack(alignment: .top, spacing: Space.sm) {
        LoroField(t.quantity, text: $line.quantity, placeholder: "1", kind: .number)
          .frame(width: 88)
        LoroField(t.price, text: Binding(get: { line.price }, set: { if $0 != line.price { setPrice($0) } }), placeholder: "0.00", kind: .number)
      }
      if offersGuide { guideView }
      if line.source == .suggested {
        if let basis = line.basis, !basis.isEmpty {
          Text(basis).loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        }
        confirm
      }
      if let problem {
        Label(problem, systemImage: "exclamationmark.circle.fill").loroText(.caption, color: Palette.bad)
          .fixedSize(horizontal: false, vertical: true)
      } else if let total = line.totalCents {
        HStack(alignment: .firstTextBaseline) {
          Text(t.w("Importe", "Amount")).loroText(.caption, color: Palette.muted)
          Spacer(minLength: Space.xs)
          Text(Money.format(total, lang: lang)).loroText(.bodyStrong).lineLimit(1).minimumScaleFactor(0.6)
            .contentTransition(.numericText())
        }
      }
      if canSavePrice { myPrice }
    }
    .padding(Space.card)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(shape.fill(Palette.surface))
    .overlay(shape.strokeBorder(line.needsConfirm ? Palette.sun : Palette.line.opacity(0.7), lineWidth: line.needsConfirm ? 2 : 1))
    .elevation(.card)
    .motion(Motion.quick, value: line.needsConfirm)
    .motion(Motion.quick, value: line.source)
  }

  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }

  /// Something typed that can't be right (not something simply still missing).
  private var problem: String? {
    let w = Words(lang)
    if !CreateRules.trimmed(line.quantity).isEmpty || !line.isBlank {
      if let q = line.quantityValue, q > 0, q <= CreateRules.maxQuantity {} else {
        return CreateRules.errorText("items: Quantity must be more than 0.", lang: lang)
      }
    }
    if !CreateRules.trimmed(line.price).isEmpty {
      guard let cents = line.cents else { return CreateRules.errorText("items: The price isn't a valid amount.", lang: lang) }
      if cents > CreateRules.maxPriceCents { return w("El precio por unidad llega hasta $1,000,000.", "The price per unit goes up to $1,000,000.") }
    }
    return nil
  }

  /// Loro's guide for this line: the quiet "¿Cuánto cobrar?", then what is typical, to decide with.
  /// Tapping an amount is him choosing it.
  @ViewBuilder private var guideView: some View {
    switch guide {
    case .busy:
      GuideLine(GuideLogic.checking(lang), busy: true)
    case .some(.none):
      GuideLine(GuideLogic.noneForLine(lang))
    case .ok(let found, let yours, let place):
      let words = CreateRules.guideWords(found, yours: yours, place: place, line: line, lang: lang)
      GuideBlock(
        lang: lang, typical: words.typical, more: words.more, amounts: GuideLogic.amounts(found), chosen: line.cents,
        warning: line.cents.flatMap { GuideLogic.warning($0, found, lang) }, caution: GuideLogic.lineCaution(lang), use: useGuide)
        .transition(.opacity)
    case .failed, nil:
      VStack(alignment: .leading, spacing: 0) {
        GuideAskButton(GuideLogic.ask(lang), action: askGuide)
        if case .failed(let why) = guide {
          Label(why, systemImage: "exclamationmark.circle.fill").loroText(.caption, color: Palette.bad)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.bottom, Space.xs)
            .transition(.rise)
        }
      }
      // A full finger tall, but only a text line's room in the card.
      .padding(.vertical, -Space.xs)
    }
  }

  /// "Guardar como mi precio": a quiet line at the foot of the card. It turns into "Guardado en
  /// Mis precios" with a tick, and can't be pressed again while the line says the same.
  @ViewBuilder private var myPrice: some View {
    VStack(alignment: .leading, spacing: 0) {
      switch priceSave {
      case .saved:
        Label(t.savedToMyPrices, systemImage: "checkmark.circle.fill")
          .loroText(.caption, color: Palette.green).fontWeight(.semibold)
          .lineLimit(1).minimumScaleFactor(0.8)
          .frame(minHeight: Size.tap, alignment: .leading)
          .transition(.pop)
      case .saving:
        HStack(spacing: Space.xs) {
          ProgressView().controlSize(.small).tint(Palette.sunDeep)
          Text(t.savingMyPrice).loroText(.caption, color: Palette.muted).fontWeight(.semibold)
        }
        .frame(minHeight: Size.tap, alignment: .leading)
      case .failed, nil:
        Button {
          Haptic.tap()
          savePrice()
        } label: {
          Label(t.saveAsMyPrice, systemImage: "tag")
            .loroText(.caption, color: Palette.green).fontWeight(.semibold)
            .lineLimit(1).minimumScaleFactor(0.8)
            .frame(minWidth: Size.tap, minHeight: Size.tap, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScale())
        if case .failed(let why) = priceSave {
          Label(why, systemImage: "exclamationmark.circle.fill").loroText(.caption, color: Palette.bad)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.bottom, Space.xs)
            .transition(.rise)
        }
      }
    }
    // The line is a full finger tall, but takes only a text line's room in the card.
    .padding(.vertical, -Space.xs)
  }

  /// "Confirmo este precio": one big, clear yes for a price Loro suggested.
  private var confirm: some View {
    let box = RoundedRectangle(cornerRadius: Radius.md, style: .continuous)
    return Button {
      Haptic.select()
      setConfirmed(!line.confirmed)
    } label: {
      HStack(spacing: Space.sm) {
        Image(systemName: line.confirmed ? "checkmark.circle.fill" : "circle")
          .font(.system(size: 22, weight: .semibold))
          .foregroundStyle(line.confirmed ? Palette.green : Palette.sunDeep)
          .contentTransition(.symbolEffect(.replace))
        Text(t.confirmPrice).loroText(.bodyStrong).lineLimit(2).minimumScaleFactor(0.85)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, Space.md)
      .frame(minHeight: Size.field)
      .background(box.fill(line.confirmed ? Palette.greenSoft : Palette.sunSoft))
      .overlay(box.strokeBorder(line.confirmed ? Palette.green.opacity(0.35) : Palette.sun, lineWidth: 1))
      .contentShape(Rectangle())
    }
    .buttonStyle(PressScale(0.98))
    .accessibilityAddTraits(line.confirmed ? .isSelected : [])
    .motion(Motion.quick, value: line.confirmed)
  }
}
