import LoroKit
import SwiftUI

// The details of this document, in one sheet: when it's due, reminders, sales tax, a late fee, how
// to get paid, the document's language, notes. Everything starts from the saved settings; what is
// changed here goes on this document and, once it's saved, becomes the starting point next time.

public struct TermsSheet: View {
  /// A part of the sheet, for opening it at that part.
  public enum Part: Hashable, Sendable { case due, tax, lateFee, pay, language, notes, business }

  let model: CreateModel
  let startAt: Part
  let onDone: () -> Void

  public init(model: CreateModel, startAt: Part = .due, onDone: @escaping () -> Void = {}) {
    self.model = model; self.startAt = startAt; self.onDone = onDone
  }

  public var body: some View {
    Screen {
      TermsPage(model: model, startAt: startAt, onDone: onDone)
    }
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
  }
}

private struct TermsPage: View {
  @Bindable var model: CreateModel
  let startAt: TermsSheet.Part
  let onDone: () -> Void
  @State private var lateAmount: String
  @State private var latePercent: String
  @State private var grace: String
  @State private var statesOpen = false
  @State private var businessOpen = false

  init(model: CreateModel, startAt: TermsSheet.Part, onDone: @escaping () -> Void) {
    self.model = model; self.startAt = startAt; self.onDone = onDone
    var amount = "25", percent = "1.5", days = "5"
    switch model.draft.lateFee {
    case .none: break
    case .flat(let cents, let g): amount = CreateRules.priceText(cents); days = String(g)
    case .percent(let p, let g): percent = CreateRules.numberText(p); days = String(g)
    }
    _lateAmount = State(initialValue: amount)
    _latePercent = State(initialValue: percent)
    _grace = State(initialValue: days)
  }

  private var t: CreateText { CreateText(model.lang) }
  private var invoice: Bool { model.draft.kind == .invoice }

  var body: some View {
    let problems = model.problems
    VStack(spacing: 0) {
      TopBar(t.details) { StatusPill(t.kind(model.draft.kind)) }
        .padding(.top, Space.sm)
      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: Space.xl) {
            due.id(TermsSheet.Part.due)
            tax(problems).id(TermsSheet.Part.tax)
            if invoice { lateFee(problems).id(TermsSheet.Part.lateFee) }
            pay(problems).id(TermsSheet.Part.pay)
            language.id(TermsSheet.Part.language)
            notes.id(TermsSheet.Part.notes)
            business(problems).id(TermsSheet.Part.business)
            Label(t.rememberHint, systemImage: "bookmark")
              .loroText(.caption, color: Palette.muted)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
          .padding(.horizontal, Space.screen)
          .padding(.top, Space.sm)
          .padding(.bottom, Space.xl)
        }
        .scrollBounceBehavior(.basedOnSize)
        .dragDismissesKeyboard()
        .onAppear {
          if startAt != .due { proxy.scrollTo(startAt, anchor: .top) }
        }
      }
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      LoroButton(t.done, action: onDone)
        .padding(.horizontal, Space.screen)
        .padding(.vertical, Space.sm)
        .background(Palette.page)
    }
    .sheet(isPresented: $statesOpen) {
      StateList(selected: model.draft.state, lang: model.lang) { code in
        model.draft.state = code
        statesOpen = false
      }
    }
    .motion(Motion.move, value: model.draft.taxEnabled)
    .motion(Motion.move, value: model.draft.lateFee)
    .motion(Motion.move, value: model.draft.payment)
    .motion(Motion.move, value: businessOpen)
  }

  // MARK: When it's due, and reminders

  private var due: some View {
    let d = model.draft
    var choices = CreateRules.dueChoices.filter { invoice || $0 > 0 }
    // A saved number of days that isn't one of the usual ones is still shown as what it is.
    if !choices.contains(d.dueDays), invoice || d.dueDays > 0 { choices.append(d.dueDays) }
    return VStack(alignment: .leading, spacing: Space.sm) {
      Ask(invoice ? t.qDue : t.qValid)
      Flow {
        ForEach(choices, id: \.self) { n in
          Chip(n == 0 ? t.onReceipt : invoice ? t.inDays(n) : t.days(n), on: d.dueDays == n) { model.draft.dueDays = n }
        }
      }
      if invoice {
        Ask(t.qReminders).padding(.top, Space.sm)
        Flow {
          ForEach(CreateRules.reminderChoices, id: \.self) { n in
            Chip(n == 0 ? t.never : t.everyDays(n), on: d.reminderDays == n) { model.draft.reminderDays = n }
          }
        }
        Text(t.remindersHint).loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  // MARK: Sales tax

  private func tax(_ problems: CreateRules.Problems) -> some View {
    let d = model.draft
    let field = RoundedRectangle(cornerRadius: Radius.md, style: .continuous)
    return VStack(alignment: .leading, spacing: Space.sm) {
      Ask(t.qState)
      Button {
        Haptic.tap()
        statesOpen = true
      } label: {
        HStack(spacing: Space.xs) {
          Text(CreateRules.stateName(d.state) ?? t.chooseState)
            .loroText(.body, color: d.state.isEmpty ? Palette.muted : Palette.ink)
            .lineLimit(1).minimumScaleFactor(0.8)
          Spacer(minLength: Space.xs)
          Image(systemName: "chevron.down").font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.muted)
        }
        .padding(.horizontal, Space.md)
        .frame(minHeight: Size.field)
        .background(field.fill(Palette.surface))
        .overlay(field.strokeBorder(Palette.line, lineWidth: 1))
        .contentShape(Rectangle())
      }
      .buttonStyle(PressScale(0.98))
      .accessibilityLabel("\(t.qState) \(CreateRules.stateName(d.state) ?? t.chooseState)")
      Ask(t.qTax).padding(.top, Space.sm)
      HStack(spacing: Space.xs) {
        Chip(t.yes, on: d.taxEnabled) { model.draft.taxEnabled = true }
        Chip(t.no, on: !d.taxEnabled) { model.draft.taxEnabled = false }
      }
      if d.taxEnabled {
        LoroField(t.taxRate, text: $model.draft.taxRate, placeholder: "6", kind: .number, error: CreateRules.trimmed(d.taxRate).isEmpty ? nil : problems.sentence("taxRate"))
          .transition(.rise)
        Text(t.taxHint).loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  // MARK: Late fee

  private func lateFee(_ problems: CreateRules.Problems) -> some View {
    let fee = model.draft.lateFee
    var kind = 0
    if case .flat = fee { kind = 1 }
    if case .percent = fee { kind = 2 }
    return VStack(alignment: .leading, spacing: Space.sm) {
      Ask(t.qLate)
      Flow {
        Chip(t.lateNone, on: kind == 0) { model.draft.lateFee = .none }
        Chip(t.lateFlat, on: kind == 1) {
          // The web's starting values: $25, and 5 days of grace unless some were already set.
          let days = kind == 0 ? 5 : graceDays
          lateAmount = "25"
          grace = String(days)
          model.draft.lateFee = .flat(amountCents: 2500, graceDays: days)
        }
        Chip(t.latePercent, on: kind == 2) {
          let days = kind == 0 ? 5 : graceDays
          latePercent = "1.5"
          grace = String(days)
          model.draft.lateFee = .percent(percent: 1.5, graceDays: days)
        }
      }
      if kind == 1 {
        LoroField(t.lateAmount, text: $lateAmount, kind: .number)
          .onChange(of: lateAmount) { _, text in model.draft.lateFee = .flat(amountCents: CreateRules.parseMoney(text) ?? 0, graceDays: graceDays) }
      }
      if kind == 2 {
        LoroField(t.latePercentLabel, text: $latePercent, kind: .number)
          .onChange(of: latePercent) { _, text in model.draft.lateFee = .percent(percent: CreateRules.number(text) ?? 0, graceDays: graceDays) }
      }
      if kind != 0 {
        LoroField(t.graceDays, text: $grace, kind: .number)
          .onChange(of: grace) { _, text in
            // Digits only, 0 to 90, as the web keeps it.
            let days = min(90, Int(text.filter(\.isNumber)) ?? 0)
            if text != String(days), !text.isEmpty { grace = String(days) }
            switch model.draft.lateFee {
            case .none: break
            case .flat(let cents, _): model.draft.lateFee = .flat(amountCents: cents, graceDays: days)
            case .percent(let p, _): model.draft.lateFee = .percent(percent: p, graceDays: days)
            }
          }
        if let wrong = problems.sentence("lateFee") { Note(wrong, tone: .bad) }
        Note(t.lateHint, tone: .warn)
      }
    }
  }

  private var graceDays: Int { min(90, Int(grace.filter(\.isNumber)) ?? 0) }

  // MARK: How to get paid

  private func pay(_ problems: CreateRules.Problems) -> some View {
    let p = model.draft.payment
    let own = model.draft.business
    return VStack(alignment: .leading, spacing: Space.xs) {
      Ask(t.qPay).padding(.bottom, Space.xxs)
      ChoiceRow(t.payZelle, on: p.zelle?.enabled == true) {
        model.draft.payment.zelle = p.zelle?.enabled == true ? nil : .init(enabled: true, handle: p.zelle?.handle ?? own.phone.replacingOccurrences(of: "+1", with: "", options: .anchored))
      }
      if p.zelle?.enabled == true {
        detail(LongField(text: handle(\.zelle), placeholder: t.zelleHandle, lines: 1...2, typing: .exact))
      }
      ChoiceRow(t.payVenmo, on: p.venmo?.enabled == true) {
        model.draft.payment.venmo = p.venmo?.enabled == true ? nil : .init(enabled: true, handle: p.venmo?.handle ?? "")
      }
      if p.venmo?.enabled == true {
        detail(LongField(text: handle(\.venmo), placeholder: t.venmoHandle, lines: 1...2, typing: .exact))
      }
      ChoiceRow(t.payCheck, on: p.check?.enabled == true) {
        model.draft.payment.check = p.check?.enabled == true ? nil : .init(enabled: true, payableTo: p.check?.payableTo ?? own.name)
      }
      if p.check?.enabled == true {
        detail(LongField(text: Binding(get: { model.draft.payment.check?.payableTo ?? "" }, set: { model.draft.payment.check = .init(enabled: true, payableTo: $0) }), placeholder: t.payableTo, lines: 1...2, typing: .words))
      }
      ChoiceRow(t.payBank, on: p.bank?.enabled == true) {
        model.draft.payment.bank = p.bank?.enabled == true ? nil : .init(enabled: true, details: p.bank?.details ?? "")
      }
      if p.bank?.enabled == true {
        detail(LongField(text: Binding(get: { model.draft.payment.bank?.details ?? "" }, set: { model.draft.payment.bank = .init(enabled: true, details: $0) }), placeholder: t.bankDetails, lines: 2...5, typing: .exact))
      }
      ChoiceRow(t.payCash, on: p.cash?.enabled == true) {
        model.draft.payment.cash = p.cash?.enabled == true ? nil : .init(enabled: true)
      }
      ChoiceRow(t.payCard, on: p.card?.enabled == true) {
        model.draft.payment.card = p.card?.enabled == true ? nil : .init(enabled: true, link: p.card?.link ?? "")
      }
      if p.card?.enabled == true {
        let link = model.draft.payment.card?.link ?? ""
        detail(LongField(
          text: Binding(get: { model.draft.payment.card?.link ?? "" }, set: { model.draft.payment.card = .init(enabled: true, link: $0) }),
          placeholder: "https://", lines: 1...3, typing: .exact,
          error: CreateRules.trimmed(link).isEmpty ? nil : problems.sentence("payment.card")))
      }
      ChoiceRow(t.payOther, on: p.other?.enabled == true) {
        model.draft.payment.other = p.other?.enabled == true ? nil : .init(enabled: true, text: p.other?.text ?? "")
      }
      if p.other?.enabled == true {
        detail(LongField(text: Binding(get: { model.draft.payment.other?.text ?? "" }, set: { model.draft.payment.other = .init(enabled: true, text: $0) }), placeholder: t.otherText, lines: 1...4))
      }
      if let none = problems.sentence("payment") { Note(none, tone: .bad).padding(.top, Space.xxs) }
    }
  }

  /// The detail a way to pay needs, tucked under its row.
  private func detail(_ field: LongField) -> some View {
    field
      .padding(.leading, Space.md)
      .padding(.bottom, Space.xxs)
      .transition(.rise)
  }

  private func handle(_ key: WritableKeyPath<PaymentMethods, PaymentMethods.Handle?>) -> Binding<String> {
    Binding(get: { model.draft.payment[keyPath: key]?.handle ?? "" }, set: { model.draft.payment[keyPath: key] = .init(enabled: true, handle: $0) })
  }

  // MARK: Language, notes, the business

  private var language: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      Ask(t.docLang)
      HStack(spacing: Space.xs) {
        Chip("Español", on: model.draft.docLang == .es) { model.draft.docLang = .es }
        Chip("English", on: model.draft.docLang == .en) { model.draft.docLang = .en }
      }
    }
  }

  private var notes: some View {
    LongField(t.notes, text: $model.draft.notes, lines: 2...6)
  }

  private func business(_ problems: CreateRules.Problems) -> some View {
    let b = model.draft.business
    let wrong = !problems.sentences(under: "business").isEmpty
    let open = businessOpen || wrong
    return VStack(alignment: .leading, spacing: Space.sm) {
      SectionLabel(t.business)
      if open {
        LongField(t.businessName, text: $model.draft.business.name, lines: 1...2, typing: .words, error: problems.sentence("business.name"))
        LoroField(t.yourName, text: $model.draft.business.ownerName, kind: .name)
        LoroField(t.yourPhone, text: $model.draft.business.phone, kind: .phone, error: problems.sentence("business.phone"))
        LoroField(t.yourEmail, text: $model.draft.business.email, kind: .email, error: problems.sentence("business.email"))
        LongField(t.yourAddress, text: $model.draft.business.address, lines: 1...3, typing: .words)
      } else {
        HStack(spacing: Space.sm) {
          VStack(alignment: .leading, spacing: 2) {
            Text(b.name).loroText(.bodyStrong).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            if !b.ownerName.isEmpty { Text(b.ownerName).loroText(.support, color: Palette.muted).lineLimit(1).minimumScaleFactor(0.8) }
            if !b.phone.isEmpty { Text(Phone.pretty(b.phone)).loroText(.support, color: Palette.muted).lineLimit(1) }
          }
          Spacer(minLength: Space.xs)
          LoroButton(t.change, kind: .quiet, size: .compact, fill: false) { businessOpen = true }
        }
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        .background(RoundedRectangle(cornerRadius: Radius.lg, style: .continuous).fill(Palette.surfaceSoft))
      }
    }
  }
}

/// The states, to pick one (or none).
public struct StateList: View {
  let selected: String
  let lang: Lang
  let pick: (String) -> Void
  public init(selected: String, lang: Lang = .es, pick: @escaping (String) -> Void) {
    self.selected = selected; self.lang = lang; self.pick = pick
  }
  public var body: some View {
    let t = CreateText(lang)
    Screen {
      VStack(spacing: 0) {
        TopBar(t.qState).padding(.top, Space.sm)
        ScrollViewReader { proxy in
          ScrollView {
            LazyVStack(spacing: Space.xs) {
              ChoiceRow(t.noState, on: selected.isEmpty) { pick("") }.id("")
              ForEach(CreateRules.states, id: \.code) { state in
                ChoiceRow(state.name, on: selected == state.code) { pick(state.code) }.id(state.code)
              }
            }
            .padding(.horizontal, Space.screen)
            .padding(.vertical, Space.sm)
          }
          .onAppear { if !selected.isEmpty { proxy.scrollTo(selected, anchor: .center) } }
        }
      }
    }
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
  }
}
