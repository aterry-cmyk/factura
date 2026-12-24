import LoroKit
import PhotosUI
import SwiftUI

// The business questions after the first sign-in (the web's /welcome): who you are, how customers
// reach you, where you work, how you get paid, how Loro talks, your logo. Steps 1–6 are saved
// together at the end of step 6; then his prices (the app's own step, skippable, not one of the
// seven); the logo is its own upload; then the Loro team's help when it applies, and "all set".

public struct SetupFlow: View {
  @State private var model: SetupModel
  let frozenAt: Double?
  let onLang: (Lang) -> Void
  let onDone: () -> Void

  /// `onDone` runs when the person taps "Hacer mi primera factura": the caller refreshes the app
  /// (`await app.refresh()`), which now finds the account set up. `onLang` runs when the language
  /// is changed inside the questions.
  @MainActor
  public init(model: SetupModel, frozenAt: Double? = nil, onLang: @escaping (Lang) -> Void = { _ in }, onDone: @escaping () -> Void) {
    self._model = State(initialValue: model)
    self.frozenAt = frozenAt; self.onLang = onLang; self.onDone = onDone
  }

  /// From the app's shared state: starts with what the account already has, keeps the app's language
  /// in step, and lets the app notice an ended session.
  @MainActor
  public init(app: AppModel, onDone: @escaping () -> Void) {
    let model = SetupModel(
      service: app.service,
      settings: app.me?.settings ?? Settings(lang: app.lang, onboarded: false),
      ownerName: app.me?.user.name ?? "",
      lang: app.lang)
    model.onError = { [weak app] error in _ = app?.handle(error) }
    self.init(model: model, onLang: { [weak app] in app?.lang = $0 }, onDone: onDone)
  }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        if model.step != .hello, model.step != .done {
          WizardBar(
            step: model.number, of: SetupStep.counted, canGoBack: !model.busy && !model.logoBusy && !model.prices.saving, back: { model.back() },
            trailingTitle: model.step == .prices ? model.words("Saltar", "Skip") : nil, trailing: { model.skipPrices() })
            .transition(.opacity)
        }
        StepStage(step: model.step, index: \.rawValue) { step in
          SetupPage(model: model, step: step, frozenAt: frozenAt, onDone: onDone)
        }
      }
    }
    .motion(Motion.move, value: model.step == .hello || model.step == .done)
    .onChange(of: model.answers.lang) { _, new in onLang(new) }
  }
}

/// One setup screen.
struct SetupPage: View {
  @Bindable var model: SetupModel
  let step: SetupStep
  let frozenAt: Double?
  let onDone: () -> Void
  @State private var sheet: Sheet?
  @State private var picked: PhotosPickerItem?

  enum Sheet: String, Identifiable {
    case state, country
    var id: String { rawValue }
  }

  var body: some View {
    let w = model.words
    let lang = model.lang
    let next = w("Siguiente", "Next")
    let mood = model.mood(for: step)
    let pickTitle = model.logoBusy ? w("Subiendo…", "Uploading…") : model.hasLogo ? w("Cambiar logo", "Change logo") : w("Subir mi logo", "Upload my logo")
    ScrollViewReader { proxy in
      Group {
        switch step {
        case .hello:
          BigMoment(
            mood: mood,
            title: model.answers.firstName.isEmpty ? w("¡Hola! Soy Loro.", "Hi! I'm Loro.") : w("¡Hola, \(model.answers.firstName)! Soy Loro.", "Hi, \(model.answers.firstName)! I'm Loro."),
            text: w("Te hago unas preguntas rápidas para que tus facturas salgan con tus datos. Son unos 2 minutos, y todo se puede cambiar después en Ajustes.", "A few quick questions so your invoices go out with your details. About 2 minutes, and you can change everything later in Settings."),
            frozenAt: frozenAt
          ) {
            languageChips
          } actions: {
            LoroButton(w("Empezar", "Let's go"), action: go)
          }

        case .business:
          QuestionStep(mood: mood, title: w("¿Cómo se llama tu negocio?", "What's your business called?"), support: w("Así sale arriba en tus facturas.", "That's what goes at the top of your invoices."), next: next, canContinue: model.hasAnswer, frozenAt: frozenAt, onNext: { tryNext(proxy) }) {
            errors
            LoroField(w("Nombre del negocio", "Business name"), text: $model.answers.name, placeholder: w("Pintura Hernández", "Smith Painting"), error: model.message(.name, on: step))
              .id(SetupIssue.name)
            LoroField(w("Tu nombre", "Your name"), text: $model.answers.owner, kind: .name)
            VStack(alignment: .leading, spacing: Space.xs) {
              AsideHeading(w("¿A qué te dedicas?", "What kind of work do you do?"), hint: w("Escoge todos los que hagas. Así sé cómo escribir tus trabajos.", "Pick all that apply. So I know how to write up your jobs."))
              Flow {
                ForEach(Trade.all) { trade in
                  Chip(trade.name(lang), on: Trade.list(model.answers.trade).contains(trade.id)) {
                    model.answers.trade = Trade.toggled(trade.id, in: model.answers.trade)
                  }
                }
              }
            }
          }

        case .registered:
          QuestionStep(mood: mood, title: w("¿Tu negocio está registrado?", "Is your business registered?"), support: w("Si no, no pasa nada: puedes hacer facturas igual.", "If not, that's fine: you can still make invoices."), next: next, frozenAt: frozenAt, onNext: { tryNext(proxy) }) {
            errors
            VStack(alignment: .leading, spacing: Space.xs) {
              ForEach(SetupChoices.legalEntities, id: \.self) { kind in
                ChoiceRow(SetupChoices.legalLabel(kind, lang), on: model.answers.legalEntity == kind) { model.answers.legalEntity = kind }
              }
              issue(.registration)
            }
            .id(SetupIssue.registration)
            VStack(alignment: .leading, spacing: Space.xs) {
              AsideHeading(w("¿Tienes número EIN del IRS?", "Do you have an EIN from the IRS?"), hint: w("Es el número de tu negocio para impuestos (como un Social Security del negocio).", "Your business's tax number (like a Social Security number for the business)."))
              PairChoice(first: w("Sí", "Yes"), second: w("No", "No"), chosen: model.answers.hasEin.map { $0 ? 0 : 1 }) { model.answers.hasEin = $0 == 0 }
              issue(.ein)
            }
            .id(SetupIssue.ein)
            VStack(alignment: .leading, spacing: Space.xs) {
              AsideHeading(w("¿Tienes página web?", "Do you have a website?"))
              PairChoice(first: w("Sí", "Yes"), second: w("No", "No"), chosen: model.answers.hasSite.map { $0 ? 0 : 1 }) { model.answers.hasSite = $0 == 0 }
              issue(.site)
              if model.answers.hasSite == true {
                LoroField(w("Tu página web", "Your website"), text: $model.answers.website, placeholder: w("www.minegocio.com", "www.mybusiness.com"), error: model.message(.website, on: step))
                  .webAddressInput()
                  .transition(.rise)
              }
            }
            .id(SetupIssue.site)
          }
          .motion(Motion.quick, value: model.answers.hasSite)

        case .contact:
          QuestionStep(mood: mood, title: w("¿Cómo te contactan tus clientes?", "How do customers reach you?"), support: w("Esto sale en tus facturas. Solo el teléfono y el email son importantes.", "This goes on your invoices. Phone and email matter most."), next: next, frozenAt: frozenAt, onNext: { tryNext(proxy) }) {
            errors
            LoroField(w("Teléfono", "Phone"), text: $model.answers.phone, placeholder: "(301) 555-0199", kind: .phone, error: model.message(.phone, on: step))
              .id(SetupIssue.phone)
              .onChange(of: model.answers.phone) { old, new in
                if new.count > old.count { model.answers.phone = Signup.phoneAsTyped(new) }
              }
            LoroField(w("Email", "Email"), text: $model.answers.email, placeholder: w("tu@correo.com", "you@email.com"), kind: .email, error: model.message(.email, on: step))
              .id(SetupIssue.email)
            LoroField(w("Dirección (opcional)", "Address (optional)"), text: $model.answers.address)
          }

        case .place:
          QuestionStep(mood: mood, title: w("¿En qué estado trabajas?", "Which state do you work in?"), next: next, frozenAt: frozenAt, onNext: { tryNext(proxy) }) {
            errors
            SelectRow(label: w("Estado", "State"), value: Places.state(model.answers.state)?.name(lang), placeholder: w("Escoge tu estado", "Pick your state"), error: model.message(.state, on: step)) { sheet = .state }
              .id(SetupIssue.state)
            VStack(alignment: .leading, spacing: Space.xs) {
              AsideHeading(w("¿Cobras impuesto sobre la venta?", "Do you charge sales tax?"), hint: w("Muchos contratistas no lo cobran en la mano de obra. Si no sabes, pon «No»; lo puedes cambiar en cada factura.", "Many contractors don't charge it on labor. If you're not sure, pick “No”; you can change it on each invoice."))
              PairChoice(first: w("No", "No"), second: w("Sí", "Yes"), chosen: model.answers.chargesTax ? 1 : 0) { model.answers.chargesTax = $0 == 1 }
              if model.answers.chargesTax {
                LoroField(w("Porcentaje de impuesto (%)", "Tax percent (%)"), text: $model.answers.taxRate, placeholder: "6", kind: .number, error: model.message(.taxRate, on: step))
                  .onChange(of: model.answers.taxRate) { _, new in
                    let clean = Setup.cleanRate(new)
                    if clean != new { model.answers.taxRate = clean }
                  }
                  .transition(.rise)
              }
            }
            .id(SetupIssue.taxRate)
          }
          .motion(Motion.quick, value: model.answers.chargesTax)

        case .payment:
          QuestionStep(mood: mood, title: w("¿Cómo te pagan?", "How do you get paid?"), support: w("Escoge todas las que uses. Salen en la factura para que tu cliente sepa cómo pagarte.", "Pick every one you use. They show on the invoice so your customer knows how to pay."), next: next, frozenAt: frozenAt, onNext: { tryNext(proxy) }) {
            errors
            VStack(alignment: .leading, spacing: Space.xs) {
              ForEach(PayKind.allCases) { kind in
                PayRow(model: model, kind: kind, step: step)
                  .id(SetupIssue.payDetail(kind))
              }
              issue(.payNone)
            }
            .id(SetupIssue.payNone)
            VStack(alignment: .leading, spacing: Space.xxs) {
              AsideHeading(w("¿Cuándo vence la factura?", "When is the invoice due?"))
              Flow {
                ForEach(SetupChoices.due, id: \.self) { n in
                  Chip(SetupChoices.dueLabel(n, lang), on: model.answers.dueDays == n) { model.answers.dueDays = n }
                }
              }
            }
            VStack(alignment: .leading, spacing: Space.xxs) {
              AsideHeading(w("Si no te pagan, ¿cada cuánto le recuerdo?", "If they don't pay, how often should I remind them?"))
              Flow {
                ForEach(SetupChoices.reminder, id: \.self) { n in
                  Chip(SetupChoices.reminderLabel(n, lang), on: model.answers.reminderDays == n) { model.answers.reminderDays = n }
                }
              }
            }
          }
          .motion(Motion.quick, value: model.answers.payment)

        case .voice:
          QuestionStep(
            mood: mood, title: w("¿Cómo quieres que te hable?", "How should I talk to you?"), support: w("Escoge tu país y te hablo con su acento.", "Pick your country and I'll talk with its accent."),
            next: model.busy ? w("Guardando…", "Saving…") : w("Guardar", "Save"), busy: model.busy, frozenAt: frozenAt, onNext: { tryNext(proxy) }
          ) {
            errors
            SelectRow(label: w("País", "Country"), value: Places.country(model.answers.country)?.name(lang), placeholder: w("País", "Country"), error: nil) { sheet = .country }
            VStack(spacing: Space.xs) {
              ChoiceRow(w("Voz de mujer", "Woman's voice"), on: model.answers.voiceGender == "female") { model.answers.voiceGender = "female" }
              ChoiceRow(w("Voz de hombre", "Man's voice"), on: model.answers.voiceGender == "male") { model.answers.voiceGender = "male" }
            }
            VStack(alignment: .leading, spacing: Space.xxs) {
              AsideHeading(w("Idioma de la app", "App language"))
              languageChips
            }
          }

        case .prices:
          QuestionStep(
            mood: mood, title: w("¿Cuánto cobras?", "What do you charge?"),
            support: w("Pon tus precios y Loro los usa cuando no digas uno. Lo puedes saltar.", "Add your prices and Loro uses them when you don't say one. You can skip this."),
            next: model.prices.saving ? w("Guardando…", "Saving…") : next, busy: model.prices.saving, frozenAt: frozenAt, onNext: go
          ) {
            SetupPricesStep(prices: model.prices, lang: lang)
          }
          .task { await model.prices.loadStarters() }

        case .logo:
          QuestionStep(
            mood: mood, title: w("¿Tienes un logo?", "Do you have a logo?"), support: w("Sale arriba en tus facturas. PNG o JPG, hasta 1 MB. Si no tienes, no pasa nada.", "It goes at the top of your invoices. PNG or JPG, up to 1 MB. No logo is fine too."),
            next: model.hasLogo ? next : w("Saltar", "Skip"), canContinue: !model.logoBusy, frozenAt: frozenAt, onNext: go
          ) {
            if let e = model.logoError { ErrorNote(e) }
            Card(.soft) {
              VStack(spacing: Space.md) {
                LogoPreview(data: model.logo, saved: model.hadLogo)
                PhotosPicker(selection: $picked, matching: .images, preferredItemEncoding: .compatible) {
                  Text(pickTitle)
                }
                .buttonStyle(.loro(.strong, size: .regular, busy: model.logoBusy))
                .disabled(model.logoBusy)
              }
              .frame(maxWidth: .infinity)
            }
          }
          .motion(Motion.quick, value: model.logoError)
          .motion(Motion.lively, value: model.logo)
          .onChange(of: picked) { _, item in
            guard let item else { return }
            picked = nil
            Task {
              if let data = try? await item.loadTransferable(type: Data.self) {
                await model.uploadLogo(data)
              } else {
                model.logoUnreadable()
              }
            }
          }

        case .help:
          QuestionStep(mood: mood, title: w("Te podemos ayudar", "We can help"), support: w("Muchos contratistas empiezan así. Si quieres, el equipo de Loro te ayuda:", "Lots of contractors start out like this. If you want, the Loro team can help:"), next: w("Seguir", "Continue"), frozenAt: frozenAt, onNext: go) {
            if model.offers.website {
              HelpOffer(
                model: model, wants: "website",
                title: w("Tu página web profesional", "Your professional website"),
                text: w("Lista para tus clientes, con tus trabajos, tus servicios y tu teléfono.", "Ready for your customers, with your work, your services and your phone."),
                price: "$300")
            }
            if model.offers.ein {
              HelpOffer(
                model: model, wants: "ein",
                title: w("Registrar tu negocio y sacar tu EIN", "Register your business and get your EIN"),
                text: (model.answers.legalEntity == "none"
                  ? w("Te ayudamos a registrar tu LLC y sacar tu EIN.", "We help you register your LLC and get your EIN.")
                  : w("Te ayudamos a sacar el EIN de tu negocio.", "We help you get your business's EIN."))
                  + " " + w("El IRS da el EIN gratis; nosotros hacemos el trámite por ti.", "The IRS gives EINs for free; we do the paperwork for you."),
                price: w("Te llamamos con el precio", "We'll call you with the price"))
            }
          }

        case .done:
          BigMoment(
            mood: mood,
            title: w("¡Listo! Ya estoy anotado.", "All set! Got it all down."),
            text: w("Ahora dime tu primera factura. Por ejemplo: «Factura para Juan, pintar la cocina, 2,200».", "Now tell me your first invoice. For example: “Invoice for Juan, paint the kitchen, 2,200”."),
            frozenAt: frozenAt
          ) {
            EmptyView()
          } actions: {
            LoroButton(w("Hacer mi primera factura", "Make my first invoice"), action: onDone)
          }
        }
      }
    }
    .motion(Motion.quick, value: model.attempted)
    .motion(Motion.quick, value: model.serverErrors)
    .sheet(item: $sheet) { which in
      switch which {
      case .state:
        OptionSheet(title: w("¿En qué estado trabajas?", "Which state do you work in?"), options: Places.states, chosen: model.answers.state, lang: lang, searchable: true, pick: { model.answers.state = $0.code; sheet = nil }, close: { sheet = nil })
      case .country:
        OptionSheet(title: w("País", "Country"), options: Places.countries, chosen: model.answers.country, lang: lang, pick: { model.answers.country = $0.code; sheet = nil }, close: { sheet = nil })
      }
    }
  }

  private var languageChips: some View {
    HStack(spacing: Space.xs) {
      ForEach(Lang.allCases, id: \.self) { l in
        Chip(l == .es ? "Español" : "English", on: model.answers.lang == l) { model.answers.lang = l }
      }
    }
  }

  /// What the server refused, at the top of the step it sent the person back to.
  @ViewBuilder private var errors: some View {
    if step == model.step, !model.serverErrors.isEmpty { ErrorNote(lines: model.serverErrors) }
  }

  @ViewBuilder private func issue(_ i: SetupIssue) -> some View {
    if let text = model.message(i, on: step) { IssueLine(text) }
  }

  private func go() {
    Task { await model.next() }
  }

  /// Next, and when something is missing, bring the first missing thing into view.
  private func tryNext(_ proxy: ScrollViewProxy) {
    Task {
      await model.next()
      guard model.step == step, let first = model.issues(on: step).first else { return }
      let anchor: SetupIssue = switch first {
      case .website: .site
      case .payLink: .payDetail(.card)
      default: first
      }
      withAnimation(Motion.move) { proxy.scrollTo(anchor, anchor: .center) }
    }
  }
}

/// A way to get paid: tap to switch it on, and its detail opens under it.
struct PayRow: View {
  @Bindable var model: SetupModel
  let kind: PayKind
  let step: SetupStep

  private var detail: Binding<String> {
    Binding(get: { model.answers.detail(kind) }, set: { model.answers.setDetail(kind, $0) })
  }
  private var error: String? {
    if let m = model.message(.payDetail(kind), on: step) { return m }
    return kind == .card ? model.message(.payLink, on: step) : nil
  }

  var body: some View {
    let lang = model.lang
    let on = model.answers.isOn(kind)
    VStack(alignment: .leading, spacing: Space.xs) {
      ChoiceRow(kind.title(lang), on: on) { model.toggle(kind) } leading: {
        Image(systemName: kind.icon)
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(on ? Palette.ink : Palette.muted)
          .frame(width: Size.icon)
      }
      if on, let label = kind.detailLabel(lang) {
        field(label)
          .padding(.leading, Space.md)
          .padding(.bottom, Space.xs)
          .transition(.rise)
      }
    }
  }
}

extension PayRow {
  @ViewBuilder fileprivate func field(_ label: String) -> some View {
    if kind == .card {
      LoroField(label, text: detail, placeholder: "https://", error: error).webAddressInput()
    } else {
      LoroField(label, text: detail, error: error)
    }
  }
}

/// The logo as it will look on an invoice, or the place where it will go.
struct LogoPreview: View {
  let data: Data?
  /// The account already has one saved (it can't be fetched here, so it's shown as a tick).
  let saved: Bool
  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: Radius.md, style: .continuous)
        .fill(Palette.surface)
      if let data, let image = LogoFile.image(data) {
        image.resizable().scaledToFit().padding(Space.sm)
          .transition(.pop)
      } else {
        RoundedRectangle(cornerRadius: Radius.md, style: .continuous)
          .strokeBorder(Palette.line, style: StrokeStyle(lineWidth: 2, dash: [6, 6]))
        Image(systemName: saved ? "checkmark.seal.fill" : "photo")
          .font(.system(size: 34, weight: .regular))
          .foregroundStyle(saved ? Palette.green : Palette.muted)
      }
    }
    .frame(maxWidth: 220)
    .frame(height: 132)
    .accessibilityHidden(true)
  }
}

/// One thing the Loro team can do: what it is, what it costs, and "yes, I'm interested".
struct HelpOffer: View {
  @Bindable var model: SetupModel
  let wants: String
  let title: String
  let text: String
  let price: String

  var body: some View {
    let w = model.words
    let state = model.asked[wants]
    // The soft card, so the forest button on it reads in dark mode too.
    Card(.soft) {
      VStack(alignment: .leading, spacing: Space.sm) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(title).loroText(.bodyStrong).fixedSize(horizontal: false, vertical: true)
          Text(text).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        }
        StatusPill(price, tone: .wait)
        if state == .sent {
          Label(w("Listo, te llamamos pronto", "Done, we'll call you soon"), systemImage: "checkmark.circle.fill")
            .loroText(.bodyStrong, color: Palette.green)
            .frame(minHeight: Size.tap)
            .transition(.pop)
        } else {
          LoroButton(w("Sí, me interesa", "Yes, I'm interested"), kind: .strong, size: .regular, busy: state == .busy) {
            Task { await model.askHelp(wants) }
          }
          if state == .failed { IssueLine(w("No se pudo enviar. Intenta otra vez.", "Couldn't send it. Try again.")) }
        }
      }
    }
    .motion(Motion.lively, value: state)
  }
}
