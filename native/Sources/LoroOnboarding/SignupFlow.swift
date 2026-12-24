import LoroKit
import SwiftUI

// Making an account, one question per screen: name, birthday, business, cell, email and password,
// plan, WhatsApp. Someone who came in with a phone code or with Apple skips what that already
// answered (`SignupMethod`). The language was chosen on the first screen. Nothing is saved until the end.

public struct SignupFlow: View {
  @State private var model: SignupModel
  let frozenAt: Double?
  let onDone: () -> Void
  let onBack: () -> Void
  let onSignIn: () -> Void
  let onWaitlist: (() -> Void)?
  @Environment(\.openURL) private var openURL

  /// `onDone` runs once the account exists and the person is signed in: the caller refreshes the app,
  /// which then shows the setup. `onBack` leaves from the first question (back to the welcome screen).
  /// `onSignIn` goes to the sign-in screen. `onWaitlist`, when given, replaces opening the waiting
  /// list on Loro's site from the "invite only" screen.
  @MainActor
  public init(model: SignupModel, frozenAt: Double? = nil, onDone: @escaping () -> Void, onBack: @escaping () -> Void, onSignIn: @escaping () -> Void, onWaitlist: (() -> Void)? = nil) {
    self._model = State(initialValue: model)
    self.frozenAt = frozenAt; self.onDone = onDone; self.onBack = onBack; self.onSignIn = onSignIn; self.onWaitlist = onWaitlist
  }

  /// `method` says how they came in: `.email` asks everything; a phone or Apple proof asks less.
  @MainActor
  public init(service: LoroService, lang: Lang, method: SignupMethod = .email, onDone: @escaping () -> Void, onBack: @escaping () -> Void, onSignIn: @escaping () -> Void, onWaitlist: (() -> Void)? = nil) {
    self.init(model: SignupModel(service: service, lang: lang, method: method), onDone: onDone, onBack: onBack, onSignIn: onSignIn, onWaitlist: onWaitlist)
  }

  public var body: some View {
    let w = model.words
    Screen {
      if model.inviteOnly {
        VStack(spacing: 0) {
          BackBar(label: w("Atrás", "Back"), action: onBack)
          BigMoment(
            mood: .attentive,
            title: w("Loro AI es por invitación, por ahora", "Loro AI is invite-only for now"),
            style: .title,
            text: w("Estamos abriendo poco a poco. Únete a la lista de espera y te mandamos tu invitación.", "We're opening little by little. Join the waitlist and we'll send you an invitation."),
            frozenAt: frozenAt
          ) {
            EmptyView()
          } actions: {
            LoroButton(w("Unirme a la lista de espera", "Join the waitlist")) {
              if let onWaitlist { onWaitlist() } else { openURL(OnboardingLinks.waitlist) }
            }
            LoroButton(w("Ya tengo cuenta", "I already have an account"), kind: .quiet, size: .regular, action: onSignIn)
          }
        }
        .transition(.opacity)
      } else {
        VStack(spacing: 0) {
          WizardBar(step: model.number, of: model.total, canGoBack: !model.busy, back: {
            if !model.back() { onBack() }
          })
          StepStage(step: model.step, index: \.rawValue) { step in
            SignupPage(model: model, step: step, frozenAt: frozenAt, finish: finish, onSignIn: onSignIn, onStartOver: onBack)
          }
        }
      }
    }
    .motion(Motion.move, value: model.inviteOnly)
  }

  private func finish(_ whatsapp: Bool) {
    Task {
      if await model.finish(whatsapp: whatsapp) { onDone() }
    }
  }
}

/// One sign-up question.
struct SignupPage: View {
  @Bindable var model: SignupModel
  let step: SignupStep
  let frozenAt: Double?
  let finish: (Bool) -> Void
  let onSignIn: () -> Void
  /// Back to the first screen, when the proof they came in with can't be used any more.
  let onStartOver: () -> Void
  /// The terms or the privacy page, open over the last step.
  @State private var legal: LegalPage?

  var body: some View {
    let w = model.words
    let next = w("Siguiente", "Next")
    let mood = model.mood(for: step)
    Group {
      switch step {
      case .name:
        QuestionStep(mood: mood, title: w("¿Cómo te llamas?", "What's your name?"), support: w("Así te saluda Loro.", "So Loro can greet you."), next: next, canContinue: model.hasAnswer, frozenAt: frozenAt, onNext: go) {
          LoroField(w("Tu nombre", "Your name"), text: $model.answers.name, placeholder: w("Juan Hernández", "John Smith"), kind: .name, error: model.error(under: .name), onSubmit: go)
          note
        }
      case .birthday:
        QuestionStep(
          mood: mood, title: w("¿Cuándo es tu cumpleaños?", "When's your birthday?"),
          support: w("Loro te felicita ese día. Si prefieres, sáltalo.", "Loro wishes you a happy birthday. Skip it if you'd rather."),
          next: model.answers.birthday == nil ? w("Saltar", "Skip") : next, frozenAt: frozenAt, onNext: go
        ) {
          BirthdayPicker(model: model)
          note
        }
      case .company:
        QuestionStep(mood: mood, title: w("¿Cómo se llama tu negocio?", "What's your business called?"), support: w("Sale en tus facturas.", "It goes on your invoices."), next: next, canContinue: model.hasAnswer, frozenAt: frozenAt, onNext: go) {
          LoroField(w("Negocio", "Business"), text: $model.answers.company, placeholder: w("Pintura Hernández LLC", "Smith Painting LLC"), error: model.error(under: .company), onSubmit: go)
          note
        }
      case .phone:
        QuestionStep(mood: mood, title: w("Tu número de celular", "Your cell number"), support: w("Para que tus clientes y Loro te encuentren.", "So your clients and Loro can reach you."), next: next, canContinue: model.hasAnswer, frozenAt: frozenAt, onNext: go) {
          LoroField(w("Celular", "Cell"), text: $model.answers.phone, placeholder: "(703) 555-0123", kind: .phone, error: model.error(under: .phone), onSubmit: go)
            .onChange(of: model.answers.phone) { old, new in
              // Shape it as it's typed, never while deleting.
              if new.count > old.count { model.answers.phone = Signup.phoneAsTyped(new) }
            }
          note
        }
      case .account:
        QuestionStep(mood: mood, title: w("Tu email y una contraseña", "Your email and a password"), support: w("Con esto entras a Loro.", "This is how you sign in."), next: next, canContinue: model.hasAnswer, frozenAt: frozenAt, onNext: go) {
          LoroField(w("Tu email", "Your email"), text: $model.answers.email, placeholder: w("tu@correo.com", "you@email.com"), kind: .email, error: model.error(under: .email))
          if model.emailTaken {
            LoroButton(w("Entrar", "Sign in"), kind: .quiet, size: .regular, action: onSignIn)
              .transition(.rise)
          }
          VStack(alignment: .leading, spacing: Space.xs) {
            LoroField(w("Contraseña", "Password"), text: $model.answers.password, kind: .password, error: model.error(under: .password), onSubmit: go)
            if model.error(under: .password) == nil {
              Text(w("Mínimo 8 caracteres, con letras y números.", "At least 8 characters, with letters and numbers."))
                .loroText(.caption, color: Palette.muted)
            }
          }
          note
        }
      case .plan:
        QuestionStep(mood: mood, title: w("Escoge tu plan", "Choose your plan"), support: w("Los dos empiezan con \(PlanOption.trialDays) días gratis.", "Both start with \(PlanOption.trialDays) days free."), next: next, frozenAt: frozenAt, onNext: go) {
          note
          VStack(alignment: .leading, spacing: Space.xs) {
            ForEach(PlanOption.all) { plan in
              PlanCard(plan: plan, lang: model.lang, on: model.answers.plan == plan.id) { model.answers.plan = plan.id }
            }
            if let e = model.error(under: .plan) { IssueLine(e) }
            Text(PlanOption.trialNote(model.lang)).loroText(.caption, color: Palette.muted)
              .fixedSize(horizontal: false, vertical: true)
              .padding(.horizontal, Space.xxs)
          }
        }
      case .whatsapp:
        QuestionStep(
          mood: mood, title: w("¿Loro por WhatsApp?", "Loro on WhatsApp?"),
          support: nil,
          next: model.busy ? w("Creando tu cuenta…", "Creating your account…") : w("Sí, quiero Loro en WhatsApp", "Yes, I want Loro on WhatsApp"),
          busy: model.busy, frozenAt: frozenAt, onNext: { finish(true) }
        ) {
          note
          Card(.soft) {
            VStack(alignment: .leading, spacing: Space.sm) {
              WhatsAppLine(icon: "mic.fill", text: w("Mándale una nota de voz a Loro y te devuelve la factura lista.", "Send Loro a voice note and get the invoice back, ready."))
              WhatsAppLine(icon: "hand.raised.fill", text: w("Nada le llega a tu cliente sin que digas «Enviar».", "Nothing reaches your client until you say \"Send\"."))
              WhatsAppLine(icon: "gearshape.fill", text: w("Lo conectas después en Ajustes.", "You connect it afterwards in Settings."))
            }
          }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
          VStack(spacing: 0) {
            LoroButton(w("Ahora no", "Not now"), kind: .quiet, size: .regular) { finish(false) }
              .disabled(model.busy)
            // Either button makes the account, so the terms are named right under them, always in
            // view (inside the scrolling part, a short phone hid them below the fold).
            LegalLine(lang: model.lang) { legal = $0 }
              .disabled(model.busy)
          }
          .padding(.horizontal, Space.screen)
          .padding(.bottom, Space.xxs)
          .background(Palette.page)
        }
      }
    }
    .motion(Motion.quick, value: model.errorCode)
    .motion(Motion.quick, value: model.answers.plan)
    .sheet(item: $legal) { page in LegalSheet(page: page, service: model.service, lang: model.lang) { legal = nil } }
  }

  @ViewBuilder private var note: some View {
    if step == model.step, let text = model.note {
      ErrorNote(text)
      if model.mustStartOver {
        LoroButton(model.words("Volver al inicio", "Back to the start"), kind: .quiet, size: .regular, action: onStartOver)
          .transition(.rise)
      }
    }
  }

  private func go() { model.next() }
}

/// One of the three sentences about Loro on WhatsApp.
private struct WhatsAppLine: View {
  let icon: String
  let text: String
  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Image(systemName: icon)
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Palette.green)
        .frame(width: Size.icon)
      Text(text).loroText(.body).fixedSize(horizontal: false, vertical: true)
    }
  }
}

/// The birthday: a wheel on iPhone, with the chosen day said in words above it.
struct BirthdayPicker: View {
  @Bindable var model: SignupModel
  @Environment(\.compact) private var compact
  private static let utc = TimeZone(identifier: "UTC")!

  private var date: Binding<Date> {
    Binding(
      get: { Dates.day(model.answers.birthday ?? Signup.birthdayStart) ?? Date(timeIntervalSince1970: 0) },
      set: { model.answers.birthday = Signup.iso($0) })
  }
  private var calendar: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = Self.utc
    return c
  }

  var body: some View {
    let w = model.words
    let chosen = model.answers.birthday
    VStack(alignment: .leading, spacing: Space.xs) {
      Card {
        VStack(spacing: Space.xs) {
          Text(chosen.map { Dates.long($0, lang: model.lang) } ?? w("Gira para escoger el día", "Spin to pick the day"))
            .loroText(.heading, color: chosen == nil ? Palette.muted : Palette.ink)
            .frame(maxWidth: .infinity)
            .multilineTextAlignment(.center)
            .contentTransition(.opacity)
          wheel(w)
            // Days are kept as UTC dates, so the wheel must count in UTC too or it shows the day before.
            .environment(\.timeZone, Self.utc)
            .environment(\.calendar, calendar)
            .environment(\.locale, Locale(identifier: model.lang == .es ? "es_US" : "en_US"))
            .frame(maxWidth: .infinity)
        }
      }
      if let e = model.error(under: .birthday) { IssueLine(e) }
      if chosen != nil {
        LoroButton(w("Quitar la fecha", "Clear the date"), kind: .quiet, size: .compact, fill: false) { model.answers.birthday = nil }
          .transition(.opacity)
      }
    }
    .motion(Motion.quick, value: chosen)
  }

  @ViewBuilder private func wheel(_ w: Words) -> some View {
    let picker = DatePicker(w("Fecha", "Date"), selection: date, in: Signup.birthdayRange(today: model.today), displayedComponents: .date)
      .labelsHidden()
    #if os(iOS)
    // The wheel is 216 points tall as it comes; a short screen gets a shorter window onto it.
    picker.datePickerStyle(.wheel).frame(height: compact ? 150 : 200).clipped()
    #else
    picker
    #endif
  }
}

/// A plan to choose: its name, the free trial and the price after it, and what it gives.
struct PlanCard: View {
  let plan: PlanOption
  let lang: Lang
  let on: Bool
  let action: () -> Void

  var body: some View {
    let w = Words(lang)
    Button {
      Haptic.select()
      action()
    } label: {
      HStack(alignment: .top, spacing: Space.xs) {
        Image(systemName: on ? "checkmark.circle.fill" : "circle")
          .font(.system(size: 22, weight: .semibold))
          .foregroundStyle(on ? Palette.green : Palette.line)
          .contentTransition(.symbolEffect(.replace))
        VStack(alignment: .leading, spacing: Space.xxs) {
          // The name and "Más popular" side by side; the pill drops under the name when narrow.
          Flow(spacing: Space.xs, lineSpacing: Space.xxs) {
            Text(plan.name(lang)).loroText(.bodyStrong).lineLimit(1).minimumScaleFactor(0.8)
            if plan.popular { StatusPill(w("Más popular", "Most popular"), tone: .good) }
          }
          // Free today comes first and in green; the price after it is said just as plainly.
          (Text(PlanOption.trialWords(lang)).fontWeight(.bold).foregroundStyle(Palette.green)
            + Text(plan.afterTrial(lang)))
            .loroText(.support)
            .fixedSize(horizontal: false, vertical: true)
          VStack(alignment: .leading, spacing: 2) {
            ForEach(plan.perks(lang), id: \.self) { perk in
              HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
                Image(systemName: "checkmark")
                  .font(.system(size: 11, weight: .bold))
                  .foregroundStyle(Palette.green)
                Text(perk).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
              }
            }
          }
          .padding(.top, Space.xxs)
        }
        Spacer(minLength: 0)
      }
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(shape.fill(on ? Palette.sunSoft : Palette.surface))
      .overlay(shape.strokeBorder(on ? Palette.sun : Palette.line, lineWidth: on ? 2 : 1))
      .contentShape(Rectangle())
    }
    .buttonStyle(PressScale(0.98))
    .motion(Motion.quick, value: on)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(on ? .isSelected : [])
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }
}
