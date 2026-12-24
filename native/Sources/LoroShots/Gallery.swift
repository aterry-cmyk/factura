import LoroKit
import ShotKit
import SwiftUI

// Every screen in a known state, for the picture run. Add a screen here when it's built.

@MainActor
enum Gallery {
  static let t = Shots.t

  static let all: [Shot] = [
    Shot("00-intro-call", dark: true) { IntroStoryView(lang: .es, startAt: 0, frozen: true) {} },
    Shot("00-intro-paid") { IntroStoryView(lang: .es, startAt: 3, frozen: true) {} },
    Shot("01-welcome", dark: true) { WelcomeView(lang: .constant(.es), frozenAt: t, start: {}, signIn: {}) },
    Shot("10-home", dark: true) {
      HomeHost(state: HomeState(
        name: "José Hernández",
        examples: ["Factura para Juan, pinté la cocina, $2,200", "Estimado para Ana: baño completo, $8,500"]))
    },
    Shot("11-home-resume", dark: false) {
      HomeHost(state: HomeState(
        name: "José Hernández",
        resume: .init(kind: .invoice, summary: "Factura · María Rodríguez · $1,350"),
        examples: ["Factura para Juan, pinté la cocina, $2,200", "Estimado para Ana: baño completo, $8,500"]))
    },
    Shot("20-voice-listening", dark: true) { VoiceHost(state: VoiceState(phase: .hearing, heard: "Factura para María por pintar la sala y el comedor, cuatrocientos cincuenta", level: 0.7)) },
    Shot("21-voice-thinking", dark: false) { VoiceHost(state: VoiceState(phase: .thinking, heard: "Factura para María por pintar la sala y el comedor, cuatrocientos cincuenta dólares")) },
    Shot("22-voice-speaking", dark: false) { VoiceHost(state: VoiceState(phase: .speaking, heard: "Factura para María", reply: "Listo: factura para María por $450. ¿Se la mando?", level: 0.6)) },
    Shot("23-voice-idle", dark: false) { VoiceHost(state: VoiceState(phase: .idle)) },
    Shot("24-voice-error", dark: false) { VoiceHost(state: VoiceState(phase: .error("No te escuché. Toca a Loro y dímelo otra vez."))) },
    Shot("90-system", dark: true) { SystemSheet() },
  ]
}

struct HomeHost: View {
  @State var state: HomeState
  @State var tab: LoroKit.Tab = .loro
  var body: some View {
    VStack(spacing: 0) {
      HomeView(state: $state, frozenAt: Gallery.t, now: Date(timeIntervalSince1970: 1_798_000_000 + 9 * 3600))
      TabBar(tab: $tab)
    }
    .background(Palette.page)
  }
}

struct VoiceHost: View {
  @State var state: VoiceState
  var body: some View { VoiceView(state: $state, frozenAt: Gallery.t) }
}

/// The design system on one page: type, colour, buttons, fields, pills.
struct SystemSheet: View {
  @State var text = "Pintura Hernández"
  @State var empty = ""
  var body: some View {
    Screen {
      ScrollView {
        VStack(alignment: .leading, spacing: Space.md) {
          Text("Display 32").loroText(.display)
          Text("Title 26").loroText(.title)
          Text("Heading 20").loroText(.heading)
          Text("$26,440.00").loroText(.figure)
          Text("Body strong 17").loroText(.bodyStrong)
          Text("Body 17: dime el trabajo y te hago la factura.").loroText(.body)
          Text("Support 15: todo se puede cambiar después.").loroText(.support, color: Palette.muted)
          Text("Caption 13").loroText(.caption, color: Palette.muted)
          LoroButton("Botón principal") {}
          HStack(spacing: Space.xs) {
            LoroButton("Fuerte", kind: .strong, size: .regular) {}
            LoroButton("Tranquilo", kind: .quiet, size: .regular) {}
          }
          HStack(spacing: Space.xs) {
            LoroButton("Compacto", kind: .primary, size: .compact, fill: false) {}
            LoroButton("Borrar", kind: .danger, size: .compact, fill: false) {}
            Chip("Todas", on: true) {}
            Chip("Enviadas") {}
          }
          LoroField("Nombre de tu empresa", text: $text)
          LoroField("Tu email", text: $empty, placeholder: "tu@correo.com", kind: .email, error: "Escribe tu email.")
          HStack(spacing: Space.xs) {
            StatusPill("Borrador")
            StatusPill("Pagada", tone: .good)
            StatusPill("Enviada", tone: .wait)
            StatusPill("Vencida", tone: .bad)
          }
          StepProgress(step: 3, of: 8)
        }
        .padding(Space.screen)
      }
    }
  }
}
