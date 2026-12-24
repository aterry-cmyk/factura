import LoroKit
import SwiftUI

// "Continue with phone": the number, then the six boxes for the code that was texted. The same two
// screens sign someone in or start their account; which one it was comes back in `onResult`.

public struct PhoneSignInFlow: View {
  @State private var model: PhoneSignInModel
  let frozenAt: Double?
  let onBack: () -> Void
  let onEmail: () -> Void

  /// `onResult` gets the server's answer to a correct code: signed in (the caller refreshes the app),
  /// a new number (the sign-up questions, with the proof), or an account to connect (the email
  /// sign-in, with the proof). `onBack` leaves from the number screen. `onEmail` is the way out when
  /// texting can't be used: the email sign-in.
  @MainActor
  public init(model: PhoneSignInModel, frozenAt: Double? = nil, onResult: @escaping (PhoneCheck) -> Void, onBack: @escaping () -> Void, onEmail: @escaping () -> Void) {
    model.onResult = onResult
    self._model = State(initialValue: model)
    self.frozenAt = frozenAt; self.onBack = onBack; self.onEmail = onEmail
  }

  @MainActor
  public init(service: LoroService, lang: Lang, onResult: @escaping (PhoneCheck) -> Void, onBack: @escaping () -> Void, onEmail: @escaping () -> Void) {
    self.init(model: PhoneSignInModel(service: service, lang: lang), onResult: onResult, onBack: onBack, onEmail: onEmail)
  }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        // Two steps here and the questions (or the app) after them: the bar never reads "finished".
        WizardBar(step: model.stage.rawValue + 1, of: 3, canGoBack: !model.code.isChecking, back: {
          if model.stage == .code { model.changeNumber() } else { onBack() }
        })
        StepStage(step: model.stage, index: \.rawValue) { stage in
          switch stage {
          case .phone: PhoneNumberPage(model: model, frozenAt: frozenAt, onEmail: onEmail)
          case .code: PhoneCodePage(model: model, frozenAt: frozenAt)
          }
        }
      }
    }
  }
}

// MARK: The number

struct PhoneNumberPage: View {
  @Bindable var model: PhoneSignInModel
  let frozenAt: Double?
  let onEmail: () -> Void

  var body: some View {
    let w = model.words
    QuestionStep(
      mood: model.mood(for: .phone),
      title: w("¿Cuál es tu celular?", "What's your cell number?"),
      support: w("Te mandamos un código por mensaje de texto.", "We'll text you a code."),
      next: model.busy ? w("Enviando…", "Sending…") : w("Enviar código", "Send code"),
      canContinue: model.ready, busy: model.busy, frozenAt: frozenAt, onNext: send
    ) {
      PhoneNumberField(label: w("Celular", "Cell"), text: $model.number, autofocus: frozenAt == nil, onSubmit: send)
        .onChange(of: model.number) { _, new in model.numberEdited(new) }
      if let note = model.note {
        ErrorNote(note)
        if PhoneNumberPageRules.offersEmail(model.errorCode) {
          LoroButton(w("Continuar con correo", "Continue with email"), kind: .quiet, size: .regular, action: onEmail)
            .transition(.rise)
        }
      }
      Text(w("Solo celulares de Estados Unidos y Canadá. Pueden aplicar cargos de tu compañía por el mensaje.", "US and Canadian cell numbers only. Your carrier's message rates may apply."))
        .loroText(.caption, color: Palette.muted)
        .fixedSize(horizontal: false, vertical: true)
    }
    .motion(Motion.quick, value: model.errorCode)
  }

  private func send() {
    Task { await model.send() }
  }
}

public enum PhoneNumberPageRules {
  /// Texting can't help right now (not connected, the demo, too many codes, the text failed): the
  /// number screen offers the email door. A mistyped number doesn't: that is fixed by typing.
  public static func offersEmail(_ code: String?) -> Bool {
    code == "sms_setup" || code == "setup" || code == "demo" || code == "too_many" || code == "sms_failed"
  }
}

/// The number field: a fixed "+1" in front, big digits, the number pad. It looks like `LoroField`.
struct PhoneNumberField: View {
  let label: String
  @Binding var text: String
  let autofocus: Bool
  let onSubmit: () -> Void
  @FocusState private var focused: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(label).loroText(.caption, color: Palette.muted)
      HStack(spacing: Space.sm) {
        // The country can't be changed: Loro only texts US and Canadian numbers.
        HStack(spacing: Space.xxs + 2) {
          Text("🇺🇸").font(.loro(.heading))
          Text("+1").loroText(.heading)
        }
        .fixedSize()
        .accessibilityElement()
        .accessibilityLabel("+1")
        Rectangle().fill(Palette.line).frame(width: 1, height: Space.xl)
        TextField("", text: $text)
          .textFieldStyle(.plain)
          .font(.loro(.heading))
          .foregroundStyle(Palette.ink)
          .focused($focused)
          .onSubmit(onSubmit)
          .phoneNumberInput()
          .accessibilityLabel(label)
          .background(alignment: .leading) {
            if text.isEmpty {
              Text("(201) 555-0123").loroText(.heading, color: Palette.muted.opacity(0.45)).lineLimit(1)
                .allowsHitTesting(false).accessibilityHidden(true)
            }
          }
      }
      .padding(.horizontal, Space.md)
      .frame(minHeight: Size.field + Space.xs)
      .background(shape.fill(Palette.surface))
      .overlay(shape.strokeBorder(focused ? Palette.green : Palette.line, lineWidth: focused ? 2 : 1))
      .contentShape(Rectangle())
      .onTapGesture { focused = true }
      .motion(Motion.quick, value: focused)
    }
    .task {
      // The keypad comes up by itself, once the screen has slid in.
      guard autofocus else { return }
      try? await Task.sleep(nanoseconds: 450_000_000)
      focused = true
    }
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
}

// MARK: The code

struct PhoneCodePage: View {
  @Bindable var model: PhoneSignInModel
  let frozenAt: Double?
  @FocusState private var focused: Bool
  @Environment(\.accessibilityReduceMotion) private var reduce
  @Environment(\.compact) private var compact

  var body: some View {
    let w = model.words
    ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        HStack(alignment: .bottom, spacing: Space.sm) {
          MascotBadge(model.mood(for: .code), diameter: 76, frozenAt: frozenAt)
          VStack(alignment: .leading, spacing: Space.xxs) {
            Text(w("Escribe el código", "Enter the code")).loroText(.title).fixedSize(horizontal: false, vertical: true)
              .accessibilityAddTraits(.isHeader)
            Text(PhoneWords.sentTo(model.sentTo, w)).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
          }
        }
        VStack(alignment: .leading, spacing: Space.sm) {
          boxes(w)
          if model.code.isChecking || model.code.isAccepted {
            HStack(spacing: Space.xs) {
              ProgressView().tint(Palette.sunDeep).controlSize(.small)
              Text(w("Revisando…", "Checking…")).loroText(.support, color: Palette.muted)
            }
            .transition(.opacity)
          }
          if let note = model.codeNote { ErrorNote(note) }
        }
        VStack(spacing: Space.xxs) {
          resend(w)
          LoroButton(w("Cambiar número", "Change number"), kind: .quiet, size: .compact, fill: false) { model.changeNumber() }
            .disabled(model.code.isChecking)
        }
        .frame(maxWidth: .infinity)
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.md)
      .padding(.bottom, Space.xl)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollBounceBehavior(.basedOnSize)
    .motion(Motion.quick, value: model.code.phase)
    .task {
      guard frozenAt == nil else { return }
      try? await Task.sleep(nanoseconds: 450_000_000)
      focused = true
    }
    // After a refusal the boxes are empty again: the keypad should still be there to type into.
    .onChange(of: model.code.shakes) { focused = true }
  }

  /// Six boxes over one real text field. The field is what the keypad, pasting and the code from the
  /// text message type into; it is see-through, and the boxes show what it holds.
  private func boxes(_ w: Words) -> some View {
    let entry = model.code
    let typed = Array(entry.digits)
    return HStack(spacing: Space.xs) {
      ForEach(0..<CodeEntry.length, id: \.self) { i in
        let shape = RoundedRectangle(cornerRadius: Radius.md, style: .continuous)
        let active = entry.activeBox == i && (focused || frozenAt != nil)
        Text(i < typed.count ? String(typed[i]) : " ")
          .loroText(.figure)
          .frame(maxWidth: 56)
          .frame(height: compact ? Size.field : Size.field + Space.sm)
          .background(shape.fill(Palette.surface))
          .overlay(shape.strokeBorder(entry.errorCode != nil ? Palette.bad : active ? Palette.green : Palette.line, lineWidth: active || entry.errorCode != nil ? 2 : 1))
      }
    }
    .frame(maxWidth: .infinity)
    .overlay {
      TextField("", text: Binding(get: { model.code.digits }, set: { model.typed($0) }))
        .textFieldStyle(.plain)
        .foregroundStyle(.clear)
        .tint(.clear)
        .focused($focused)
        .oneTimeCodeInput()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // Never disabled: that would drop the keypad on every check. Keys pressed while a code is
        // with the server are simply not taken (`CodeEntry.type`).
        .accessibilityLabel(w("Código de 6 dígitos", "6-digit code"))
        .accessibilityValue(entry.digits)
    }
    .contentShape(Rectangle())
    .onTapGesture { focused = true }
    .modifier(Shake(travel: CGFloat(entry.shakes), reach: reduce ? 0 : Space.xs))
    .motion(Motion.lively, value: entry.shakes)
  }

  /// "Reenviar código", counting down the seconds until it can be pressed.
  @ViewBuilder private func resend(_ w: Words) -> some View {
    if frozenAt != nil {
      resendButton(left: model.secondsLeft(), w)
    } else {
      TimelineView(.periodic(from: .now, by: 1)) { _ in
        resendButton(left: model.secondsLeft(), w)
      }
    }
  }

  private func resendButton(left: Int, _ w: Words) -> some View {
    LoroButton(PhoneWords.resend(secondsLeft: left, w), kind: .quiet, size: .regular, busy: model.busy) {
      Task { await model.resend() }
    }
    .disabled(left > 0 || model.code.isChecking)
  }
}

/// A quick side-to-side shake: three swings for each whole step of `travel`.
struct Shake: GeometryEffect {
  var travel: CGFloat
  var reach: CGFloat
  var animatableData: CGFloat {
    get { travel }
    set { travel = newValue }
  }
  func effectValue(size: CGSize) -> ProjectionTransform {
    ProjectionTransform(CGAffineTransform(translationX: reach * sin(travel * .pi * 6), y: 0))
  }
}

extension View {
  /// The number pad, and the phone's own number offered above it.
  @ViewBuilder func phoneNumberInput() -> some View {
    #if os(iOS)
    self.keyboardType(.numberPad).textContentType(.telephoneNumber)
    #else
    self
    #endif
  }
  /// The number pad, and the code from the text message offered above it (it types itself in).
  @ViewBuilder func oneTimeCodeInput() -> some View {
    #if os(iOS)
    self.keyboardType(.numberPad).textContentType(.oneTimeCode)
    #else
    self
    #endif
  }
}
