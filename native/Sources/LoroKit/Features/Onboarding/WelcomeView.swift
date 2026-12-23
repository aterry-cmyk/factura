import SwiftUI

// The first thing anyone sees: Loro says hello and asks which language. Then the questions.

public struct WelcomeView: View {
  @Binding var lang: Lang
  let start: () -> Void
  let signIn: () -> Void
  var frozenAt: Double?
  @State private var shown = false

  public init(lang: Binding<Lang>, frozenAt: Double? = nil, start: @escaping () -> Void, signIn: @escaping () -> Void) {
    self._lang = lang; self.frozenAt = frozenAt; self.start = start; self.signIn = signIn
  }

  public var body: some View {
    let es = lang == .es
    ZStack(alignment: .top) {
      Palette.page.ignoresSafeArea()
      // The sun behind him: a soft arc, never more than a third of the screen.
      GeometryReader { geo in
        Ellipse()
          .fill(Palette.sun)
          .frame(width: geo.size.width * 1.5, height: geo.size.height * 0.62)
          .position(x: geo.size.width / 2, y: geo.size.height * 0.04)
      }
      .ignoresSafeArea()
      VStack(spacing: 0) {
        Spacer(minLength: Space.md)
        Mascot(.hello, size: 210, frozenAt: frozenAt)
          .arrives(0, shown: shown || frozenAt != nil)
        Spacer(minLength: Space.lg)
        VStack(spacing: Space.xs) {
          Text(es ? "¡Hola! Soy Loro." : "Hi! I'm Loro.").loroText(.display).multilineTextAlignment(.center)
          Text(es ? "Dime el trabajo y te hago la factura o el estimado." : "Tell me the job and I'll write the invoice or estimate.")
            .loroText(.body, color: Palette.muted).multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, Space.xl)
        .arrives(1, shown: shown || frozenAt != nil)
        Spacer(minLength: Space.xl)
        VStack(spacing: Space.sm) {
          HStack(spacing: Space.xs) {
            ForEach(Lang.allCases, id: \.self) { l in
              Chip(l == .es ? "Español" : "English", on: lang == l) { lang = l }
            }
          }
          LoroButton(es ? "Empezar" : "Get started", action: start)
          Button(es ? "Ya tengo cuenta" : "I already have an account", action: signIn)
            .buttonStyle(.loro(.quiet, size: .regular))
        }
        .padding(.horizontal, Space.screen)
        .padding(.bottom, Space.md)
        .arrives(2, shown: shown || frozenAt != nil)
      }
      .frame(maxWidth: Size.column)
    }
    .onAppear { shown = true }
    .motion(Motion.quick, value: lang)
  }
}

/// One question in a set: Loro reacting at the top, the question, its answer, and the way forward
/// pinned to the bottom, above the keyboard.
public struct QuestionStep<Content: View>: View {
  let mood: LoroMood
  let title: String
  let support: String?
  let next: String
  let canContinue: Bool
  let busy: Bool
  let onNext: () -> Void
  let frozenAt: Double?
  let content: Content

  public init(mood: LoroMood, title: String, support: String? = nil, next: String, canContinue: Bool = true, busy: Bool = false, frozenAt: Double? = nil, onNext: @escaping () -> Void, @ViewBuilder content: () -> Content) {
    self.mood = mood; self.title = title; self.support = support; self.next = next; self.canContinue = canContinue; self.busy = busy; self.frozenAt = frozenAt; self.onNext = onNext; self.content = content()
  }

  public var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        HStack(alignment: .bottom, spacing: Space.sm) {
          MascotBadge(mood, diameter: 76, frozenAt: frozenAt)
          VStack(alignment: .leading, spacing: Space.xxs) {
            Text(title).loroText(.title).fixedSize(horizontal: false, vertical: true)
              .accessibilityAddTraits(.isHeader)
            if let support {
              Text(support).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
            }
          }
        }
        content
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.md)
      .padding(.bottom, Space.xl)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollBounceBehavior(.basedOnSize)
    .scrollDismissesKeyboardCompat()
    .safeAreaInset(edge: .bottom, spacing: 0) {
      LoroButton(next, busy: busy, action: onNext)
        .disabled(!canContinue)
        .padding(.horizontal, Space.screen)
        .padding(.vertical, Space.sm)
        .background(Palette.page)
    }
  }
}

extension View {
  @ViewBuilder func scrollDismissesKeyboardCompat() -> some View {
    #if os(iOS)
    self.scrollDismissesKeyboard(.interactively)
    #else
    self
    #endif
  }
}
