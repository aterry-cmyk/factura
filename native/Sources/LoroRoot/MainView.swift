import LoroCreate
import LoroDocs
import LoroKit
import LoroVoice
import SwiftUI

// Signed in: the four tabs, what gets pushed on top of them, and the two full-screen moments —
// talking with Loro and reviewing what he wrote.

/// A place pushed on top of the tabs.
enum Route: Hashable {
  case document(String)
  case clients
  case chat
  case web(String)
}

/// What is covering the whole screen.
enum Making: Identifiable {
  case voice(VoiceSession)
  case review(CreateModel, CreateFlow.Start)
  /// One identity for both, so going from talking to reviewing changes what's on the cover instead
  /// of closing it and opening another.
  var id: String { "making" }
  var isVoice: Bool { if case .voice = self { true } else { false } }
}

struct MainView: View {
  let app: AppModel
  @State private var tab: LoroKit.Tab = .loro
  @State private var path: [Route] = []
  @State private var home: HomeState
  @State private var documents: DocumentsModel
  @State private var clients: ClientsModel
  @State private var chat: ChatModel
  @State private var making: Making?
  /// The live conversation, kept so Loro can be hushed when its screen goes away.
  @State private var voice: VoiceSession?
  @State private var byHand = false
  @State private var projectsToken = 0

  /// For the Simulator pictures only: what to open as soon as the screen is up.
  private let autoOpen: String?

  init(app: AppModel, autoOpen: String? = nil) {
    self.app = app
    self.autoOpen = autoOpen
    let lang = app.lang
    let explain: (Error) -> String = { app.handle($0) }
    _home = State(initialValue: HomeState(name: app.me?.user.name ?? "", lang: lang, examples: MainView.examples(lang)))
    _documents = State(initialValue: DocumentsModel(service: app.service, lang: lang, explain: explain))
    _clients = State(initialValue: ClientsModel(service: app.service, lang: lang, explain: explain))
    _chat = State(initialValue: ChatModel(service: app.service, path: "/", lang: lang, explain: explain))
  }

  private var w: Words { app.words }

  static func examples(_ lang: Lang) -> [String] {
    lang == .es
      ? ["Factura para Juan, pinté la cocina, $2,200", "Estimado para Ana: baño completo, $8,500"]
      : ["Invoice for John, painted the kitchen, $2,200", "Estimate for Ann: full bathroom, $8,500"]
  }

  var body: some View {
    NavigationStack(path: $path) {
      VStack(spacing: 0) {
        current
        TabBar(tab: $tab, es: app.lang == .es)
      }
      .background(Palette.page.ignoresSafeArea())
      .hidesNavigationBar()
      .navigationDestination(for: Route.self) { route in
        destination(route).hidesNavigationBar()
      }
    }
    .cover(item: $making) { _ in
      // The cover is its own view reading the live value. (Reading `making` straight from this
      // closure showed a blank screen on a real phone: the closure had been made before the
      // value was set, and nothing told it to run again.)
      MakingCover(making: $making, keyboard: { said in
        stopMaking()
        home.draft = said
      }, saved: { id in
        stopMaking()
        home.draft = ""
        tab = .invoices
        path = [.document(id)]
      }, close: stopMaking)
    }
    .confirmationDialog(w("¿Qué vas a escribir?", "What are you writing?"), isPresented: $byHand, titleVisibility: .visible) {
      Button(w("Una factura", "An invoice")) { write(.invoice) }
      Button(w("Un estimado", "An estimate")) { write(.estimate) }
      Button(w("Cancelar", "Cancel"), role: .cancel) {}
    }
    .onChange(of: app.lang) { _, lang in
      home.lang = lang
      home.examples = MainView.examples(lang)
    }
    .onChange(of: PushCenter.shared.openPath) { _, new in
      guard let new else { return }
      open(AppLink(path: new))
      PushCenter.shared.openPath = nil
    }
    .task {
      switch autoOpen {
      case "review": review(.typed(Sample.transcript))
      case "voice": talk()
      default: PushCenter.shared.start(service: app.service)
      }
    }
  }

  // MARK: Tabs

  @ViewBuilder private var current: some View {
    switch tab {
    case .loro:
      HomeView(state: $home, actions: .init(
        talk: talk,
        send: { text in review(.typed(text)) },
        attach: { byHand = true },
        account: { path.append(.web("/account")) },
        chat: { path.append(.chat) }))
    case .invoices:
      DocumentsView(model: documents, onOpen: { path.append(.document($0)) }, onCreate: { tab = .loro })
    case .projects:
      VStack(spacing: 0) {
        TopBar(w("Proyectos", "Projects")) {
          IconButton("arrow.clockwise", label: w("Actualizar", "Refresh"), look: .plain) { projectsToken += 1 }
        }
        WebPage(path: "/projects", web: app.service.web, lang: app.lang).id(projectsToken)
      }
    case .more:
      MoreView(app: app, onClients: { path.append(.clients) }, onOpenWeb: { path.append(.web($0)) }, onSignOut: {
        Task {
          await PushCenter.shared.stop()
          await app.signOut()
        }
      })
    }
  }

  @ViewBuilder private func destination(_ route: Route) -> some View {
    switch route {
    case .document(let id):
      DocumentScreen(id: id, app: app, onBack: back, onOpen: { path.append(.document($0)) }, onOpenWeb: { path.append(.web($0)) })
    case .clients:
      ClientsView(model: clients, onBack: back, onOpenWeb: { path.append(.web($0)) }, onCreate: {
        path = []
        tab = .loro
      })
    case .chat:
      ChatView(model: chat, onClose: back)
    case .web(let p) where p == MoreView.pricesPath:
      MyPricesScreen(app: app, onBack: back)
    case .web(let p) where p == MoreView.supportPath:
      SupportScreen(app: app, onBack: back)
    case .web(let p) where p == MoreView.storyPath:
      IntroStoryView(lang: app.lang, onDone: back)
    case .web(let p):
      WebScreen(path: p, title: WebScreen.title(for: p, w), web: app.service.web, lang: app.lang, onClose: back)
    }
  }

  private func back() {
    if !path.isEmpty { path.removeLast() }
  }

  // MARK: Making a document

  private func talk() {
    guard let me = app.me else { return }
    let session = VoiceSession(service: app.service, settings: me.settings, lang: app.lang)
    session.onReady = { model, outcome in
      // The review slides in while Loro is still saying the summary.
      making = .review(model, .outcome(outcome))
    }
    voice = session
    making = .voice(session)
    session.talk()
  }

  /// Closes whatever is covering the screen; nothing keeps listening or talking behind it.
  private func stopMaking() {
    voice?.close()
    voice = nil
    making = nil
  }

  private func review(_ start: CreateFlow.Start) {
    guard let me = app.me else { return }
    making = .review(CreateModel(service: app.service, settings: me.settings, lang: app.lang), start)
  }

  private func write(_ kind: DocKind) {
    review(.byHand(kind))
  }

  /// A tapped notification or a link.
  private func open(_ link: AppLink) {
    stopMaking()
    switch link {
    case .document(let id):
      tab = .invoices
      path = [.document(id)]
    case .documents:
      path = []
      tab = .invoices
    case .support:
      tab = .more
      path = [.web(MoreView.supportPath)]
    case .web(let p):
      path = [.web(p)]
    }
  }
}

/// What covers the screen while making a document: talking with Loro, then the review. One cover
/// for both, so going from one to the other changes its content instead of closing and reopening.
struct MakingCover: View {
  @Binding var making: Making?
  let keyboard: (String) -> Void
  let saved: (String) -> Void
  let close: () -> Void

  var body: some View {
    ZStack {
      Palette.page.ignoresSafeArea()
      switch making {
      case .voice(let session):
        VoiceScreen(session: session, keyboard: { keyboard(session.state.heard) }, close: close)
          .transition(.opacity)
      case .review(let model, let start):
        CreateFlow(model: model, start: start, onSaved: saved, onClose: close)
          .transition(.step)
      case nil:
        EmptyView()
      }
    }
    .motion(Motion.move, value: making?.isVoice)
  }
}

/// A document's page holding on to its own model: made once per document, not again each time
/// something around it changes (which would leave the page with an empty, never-loaded one).
/// "Editar" opens the same review screen used to make a document, filled in from this one; once
/// the changes are saved the page reads the document again and, if it had already gone out,
/// asks whether to send it again.
struct DocumentScreen: View {
  /// The editor that is open, with its own model.
  struct Editor: Identifiable {
    let id = UUID()
    let model: CreateModel
  }

  @State private var model: DocumentModel
  @State private var editor: Editor?
  let app: AppModel
  let onBack: () -> Void
  let onOpen: (String) -> Void
  let onOpenWeb: (String) -> Void

  init(id: String, app: AppModel, onBack: @escaping () -> Void, onOpen: @escaping (String) -> Void, onOpenWeb: @escaping (String) -> Void) {
    _model = State(initialValue: DocumentModel(id: id, service: app.service, lang: app.lang, explain: { app.handle($0) }))
    self.app = app
    self.onBack = onBack; self.onOpen = onOpen; self.onOpenWeb = onOpenWeb
  }

  var body: some View {
    DocumentView(model: model, onBack: onBack, onOpen: onOpen, onEdit: { _ in edit() }, onOpenWeb: onOpenWeb)
      .cover(item: $editor) { open in
        CreateFlow(model: open.model, start: .editing, onSaved: { _ in
          let wasSent = open.model.savedWasSent
          editor = nil
          Task { await model.edited(wasSent: wasSent) }
        }, onClose: { editor = nil })
      }
  }

  /// Only a draft or a sent, unpaid document opens (the page doesn't offer it for the rest).
  private func edit() {
    guard let me = app.me, let doc = model.doc, EditLogic.canEdit(kind: doc.kind, status: doc.status) else { return }
    editor = Editor(model: CreateModel(service: app.service, settings: me.settings, lang: app.lang, editing: doc))
  }
}

/// His price list, holding on to its own model (made once, not on every redraw). Going back
/// brings the count beside "Mis precios" up to date.
struct MyPricesScreen: View {
  let app: AppModel
  let onBack: () -> Void
  @State private var model: MyPricesModel

  init(app: AppModel, onBack: @escaping () -> Void) {
    self.app = app
    self.onBack = onBack
    _model = State(initialValue: MyPricesModel(service: app.service, lang: app.lang, explain: { [weak app] in app?.handle($0) ?? "" }))
  }

  var body: some View {
    MyPricesView(model: model, onBack: {
      let saved = model.savedCount
      app.update { $0.counts.prices = saved }
      onBack()
    })
  }
}

/// Writing to the Loro team, holding on to its own model: what he is typing survives a redraw.
struct SupportScreen: View {
  let onBack: () -> Void
  @State private var model: SupportModel

  init(app: AppModel, onBack: @escaping () -> Void) {
    self.onBack = onBack
    _model = State(initialValue: SupportModel(service: app.service, lang: app.lang, explain: { [weak app] in app?.handle($0) ?? "" }))
  }

  var body: some View {
    SupportView(model: model, onBack: onBack)
  }
}

/// The voice screen, fed by a live session.
struct VoiceScreen: View {
  let session: VoiceSession
  let keyboard: () -> Void
  let close: () -> Void
  var body: some View {
    VoiceView(
      state: Binding(get: { session.state }, set: { session.kind = $0.kind }),
      actions: .init(talk: { session.talk() }, done: { session.done() }, keyboard: keyboard, close: close))
  }
}

extension View {
  /// The system's own bar is hidden: every screen draws its own, so they all match.
  @ViewBuilder func hidesNavigationBar() -> some View {
    #if os(iOS)
    self.toolbar(.hidden, for: .navigationBar)
    #else
    self
    #endif
  }

  /// Covers the whole screen (a sheet on the Mac, where this is only drawn for pictures).
  @ViewBuilder func cover<Item: Identifiable, Content: View>(item: Binding<Item?>, @ViewBuilder content: @escaping (Item) -> Content) -> some View {
    #if os(iOS)
    self.fullScreenCover(item: item, content: content)
    #else
    self.sheet(item: item, content: content)
    #endif
  }
}
