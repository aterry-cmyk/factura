import LoroCreate
import LoroDocs
import LoroKit
import LoroOnboarding
import SwiftUI

// One screen with sample data, chosen by the launch argument `-LoroScreen <name>`. The GitHub build
// uses it to take pictures on a real iPhone Simulator; it is never reached in normal use.

struct DemoScreen: View {
  let name: String
  let app: AppModel
  @State private var home = HomeState(name: Sample.me.user.name, examples: MainView.examples(.es))
  @State private var tab: LoroKit.Tab = .loro

  var body: some View {
    let service = app.service
    switch name {
    case "intro":
      IntroStoryView(lang: .es, onDone: {})
    // The first screen, signed out. ("welcome" is its old name; the pictures workflow may still ask for it.)
    case "door", "welcome":
      DoorView(lang: .constant(.es), service: service, onPhone: {}, onEmail: {}, onApple: { _ in })
    case "phone":
      PhoneSignInFlow(model: PhoneSignInModel(service: service, lang: .es, number: "(703) 555-0123"), onResult: { _ in }, onBack: {}, onEmail: {})
    case "code":
      PhoneSignInFlow(model: PhoneSignInModel(service: service, lang: .es, number: "(703) 555-0123", stage: .code, sentTo: "+17035550123"), onResult: { _ in }, onBack: {}, onEmail: {})
    case "signin":
      SignInView(service: service, lang: .es, onSignedIn: {}, onForgot: { _ in }, onCreateAccount: {}, onBack: {})
    case "signup-name":
      SignupFlow(service: service, lang: .es, onDone: {}, onBack: {}, onSignIn: {})
    case "setup-business":
      SetupFlow(model: SetupModel(service: service, settings: Sample.settings, ownerName: Sample.me.user.name, lang: .es, step: .business), onDone: {})
    case "setup-pay":
      SetupFlow(model: SetupModel(service: service, settings: Sample.settings, ownerName: Sample.me.user.name, lang: .es, step: .payment), onDone: {})
    // The real signed-in app, opening its full-screen cover the way a tap does.
    case "main-review":
      MainView(app: app, autoOpen: "review")
    case "main-voice":
      MainView(app: app, autoOpen: "voice")
    case "voice-listening":
      VoiceView(state: .constant(VoiceState(phase: .hearing, heard: "Factura para María por pintar la sala y el comedor, cuatrocientos cincuenta", level: 0.7)))
    case "voice-speaking":
      VoiceView(state: .constant(VoiceState(phase: .speaking, heard: "Factura para María", reply: "Listo. Una factura para María: pintura de sala y comedor, $450. Total: $450.", level: 0.6)))
    case "review":
      CreateFlow(model: CreateModel(service: service, settings: Sample.settings, lang: .es), start: .typed(Sample.transcript), onSaved: { _ in }, onClose: {})
    case "documents":
      tabs(.invoices) { DocumentsView(model: DocumentsModel(service: service, lang: .es, preloaded: Sample.list), onOpen: { _ in }, onCreate: {}) }
    case "document":
      DocumentView(model: DocumentModel(id: Sample.detail.doc.id, service: service, lang: .es, detail: Sample.detail), onBack: {}, onOpen: { _ in })
    case "chat":
      ChatView(model: ChatModel(service: service, lang: .es, turns: Sample.chat, suggestions: Sample.suggestions), onClose: {})
    case "prices":
      MyPricesView(model: MyPricesModel(service: service, lang: .es, preloaded: Sample.prices), onBack: {})
    case "support":
      SupportView(model: SupportModel(service: service, lang: .es, preloaded: Sample.tickets), onBack: {})
    case "setup-prices":
      SetupFlow(model: SetupModel(service: service, settings: Sample.settings, ownerName: Sample.me.user.name, lang: .es, step: .prices), onDone: {})
    case "more":
      tabs(.more) { MoreView(app: app, onClients: {}, onOpenWeb: { _ in }, onSignOut: {}) }
    default:
      tabs(.loro) { HomeView(state: $home) }
    }
  }

  private func tabs<V: View>(_ which: LoroKit.Tab, @ViewBuilder _ content: () -> V) -> some View {
    VStack(spacing: 0) {
      content()
      TabBar(tab: .constant(which))
    }
    .background(Palette.page.ignoresSafeArea())
  }
}
