package com.loroai.app.root

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import com.loroai.app.create.CreateFlow
import com.loroai.app.create.CreateModel
import com.loroai.app.create.CreateStart
import com.loroai.app.data.AppModel
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.Sample
import com.loroai.app.docs.ChatModel
import com.loroai.app.docs.ChatView
import com.loroai.app.docs.ClientsModel
import com.loroai.app.docs.ClientsView
import com.loroai.app.docs.DocumentModel
import com.loroai.app.docs.DocumentView
import com.loroai.app.docs.DocumentsModel
import com.loroai.app.docs.DocumentsView
import com.loroai.app.docs.MorePaths
import com.loroai.app.docs.MoreView
import com.loroai.app.docs.MyPricesModel
import com.loroai.app.docs.MyPricesView
import com.loroai.app.docs.SupportModel
import com.loroai.app.docs.SupportView
import com.loroai.app.docs.WebScreen
import com.loroai.app.docs.WebTitles
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.IconLook
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Space
import com.loroai.app.kit.Tab
import com.loroai.app.kit.TopBar
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.WebPage
import com.loroai.app.voice.HomeActions
import com.loroai.app.voice.HomeState
import com.loroai.app.voice.HomeView
import com.loroai.app.voice.VoiceActions
import com.loroai.app.voice.VoiceView
import com.loroai.app.voice.rememberMicPermissionAsker
import kotlinx.coroutines.launch

// Signed in: the four tabs, what gets pushed on top of them, and the two full-screen moments —
// talking with Loro and reviewing what he wrote.

/** A place pushed on top of the tabs. */
sealed class Route {
  data class Document(val id: String) : Route()
  data object Clients : Route()
  data object Chat : Route()
  data class Web(val path: String) : Route()
}

/** What is covering the whole screen. */
sealed class Making {
  data class Voice(val session: VoiceSession) : Making()
  /** `wasSent`: the document being edited had already gone to the client. */
  data class Review(val model: CreateModel, val start: CreateStart, val wasSent: Boolean = false) : Making()
}

fun homeExamples(lang: Lang): List<String> =
  if (lang == Lang.ES) {
    listOf("Factura para Juan, pinté la cocina, \$2,200", "Estimado para Ana: baño completo, \$8,500")
  } else {
    listOf("Invoice for John, painted the kitchen, \$2,200", "Estimate for Ann: full bathroom, \$8,500")
  }

/**
 * @param autoOpen for the emulator pictures only: "review" or "voice" opens that cover at once.
 */
@Composable
fun MainView(app: AppModel, autoOpen: String? = null) {
  val scope = rememberCoroutineScope()
  val context = LocalContext.current
  val w = app.words
  val lang = app.lang
  val explain: (Throwable) -> String = { app.handle(it) }

  var tab by remember { mutableStateOf(Tab.Loro) }
  val path = remember { mutableStateListOf<Route>() }
  var forward by remember { mutableStateOf(true) }
  var home by remember { mutableStateOf(HomeState(name = app.me?.user?.name ?: "", lang = lang, examples = homeExamples(lang))) }
  val documents = remember(lang) { DocumentsModel(service = app.service, lang = lang, explain = explain) }
  val clients = remember(lang) { ClientsModel(service = app.service, lang = lang, explain = explain) }
  val chat = remember(lang) { ChatModel(service = app.service, path = "/", lang = lang, explain = explain) }
  var making by remember { mutableStateOf<Making?>(null) }
  // The live conversation, kept so Loro can be hushed when its screen goes away.
  var voice by remember { mutableStateOf<VoiceSession?>(null) }
  var byHand by remember { mutableStateOf(false) }
  var projectsToken by remember { mutableIntStateOf(0) }
  val askMic = rememberMicPermissionAsker()

  // Each open document's page keeps its model while it is somewhere in the path, so coming back
  // from the editor finds the same page (and can tell it what happened).
  val docModels = remember { mutableMapOf<String, DocumentModel>() }
  fun push(route: Route) {
    forward = true
    path.add(route)
  }
  fun back() {
    forward = false
    if (path.isNotEmpty()) path.removeAt(path.size - 1)
    // A document page that is no longer open lets go of its model.
    docModels.keys.retainAll(path.filterIsInstance<Route.Document>().map { it.id }.toSet())
  }
  /** Closes whatever is covering the screen; nothing keeps listening or talking behind it. */
  fun stopMaking() {
    voice?.release()
    voice = null
    making = null
  }
  fun documentModel(id: String): DocumentModel =
    docModels.getOrPut(id) { DocumentModel(id = id, service = app.service, lang = lang, explain = explain, hasLogo = app.me?.settings?.hasLogo == true) }
  /** "Editar" on a document's page: the review screen, filled in from the document. */
  fun edit(detail: com.loroai.app.data.DocDetail) {
    val me = app.me ?: return
    val model = CreateModel(app.service, me.settings, app.lang, draft = com.loroai.app.create.CreateDraft.of(detail.doc), editing = detail.doc.id)
    making = Making.Review(model, CreateStart.Editing, wasSent = detail.doc.status == com.loroai.app.data.DocStatus.SENT)
  }
  fun review(start: CreateStart) {
    val me = app.me ?: return
    making = Making.Review(CreateModel(app.service, me.settings, app.lang), start)
  }
  fun talk() {
    val me = app.me ?: return
    voice?.release()
    val session = VoiceSession(context, app.service, me.settings, app.lang, scope)
    session.engine.askMicPermission = askMic
    // The review slides in while Loro is still saying the summary.
    session.onReady = { model, outcome -> making = Making.Review(model, CreateStart.Outcome(outcome)) }
    voice = session
    making = Making.Voice(session)
    session.talk()
  }
  /** A tapped notification or a link. */
  fun open(link: AppLink) {
    stopMaking()
    when (link) {
      is AppLink.Document -> {
        tab = Tab.Invoices
        path.clear()
        push(Route.Document(link.id))
      }
      AppLink.Documents -> {
        path.clear()
        tab = Tab.Invoices
      }
      is AppLink.Web -> {
        path.clear()
        push(Route.Web(link.path))
      }
    }
  }

  LaunchedEffect(lang) { home = home.copy(lang = lang, examples = homeExamples(lang)) }
  val pending = LinkCenter.openPath
  LaunchedEffect(pending) {
    if (pending != null) {
      open(AppLink.of(pending))
      LinkCenter.openPath = null
    }
  }
  LaunchedEffect(autoOpen) {
    when (autoOpen) {
      "review" -> review(CreateStart.Typed(Sample.transcript))
      "voice" -> talk()
    }
  }
  // Leaving the signed-in world (signing out) frees the microphone and the player.
  DisposableEffect(Unit) { onDispose { voice?.release() } }

  BackHandler(enabled = making != null) { stopMaking() }
  BackHandler(enabled = making == null && path.isNotEmpty()) { back() }
  BackHandler(enabled = making == null && path.isEmpty() && tab != Tab.Loro) { tab = Tab.Loro }

  Box(Modifier.fillMaxSize().background(Palette.page)) {
    // The tabs stay alive underneath whatever is pushed on top of them, but while they are covered
    // a screen reader must not find them.
    val covered = path.isNotEmpty() || making != null
    Box(Modifier.fillMaxSize().then(if (covered) Modifier.clearAndSetSemantics { } else Modifier)) {
    TabScaffold(tab = tab, onTab = { tab = it }, es = lang == Lang.ES) {
    when (tab) {
      Tab.Loro -> HomeView(
        state = home,
        onState = { home = it },
        actions = HomeActions(
          talk = { talk() },
          send = { text -> review(CreateStart.Typed(text)) },
          attach = { byHand = true },
          account = { push(Route.Web("/account")) },
          chat = { push(Route.Chat) },
        ),
      )
      Tab.Invoices -> DocumentsView(model = documents, onOpen = { push(Route.Document(it)) }, onCreate = { tab = Tab.Loro })
      Tab.Projects -> Screen {
        Column(Modifier.fillMaxSize()) {
          TopBar(w("Proyectos", "Projects")) {
            LoroIconButton(LoroIcon.Refresh, label = w("Actualizar", "Refresh"), onClick = { projectsToken += 1 }, look = IconLook.Plain)
          }
          androidx.compose.runtime.key(projectsToken) {
            WebPage(path = "/projects", web = app.service.web, lang = lang, modifier = Modifier.weight(1f))
          }
        }
      }
      Tab.More -> MoreView(
        app = app,
        onClients = { push(Route.Clients) },
        onOpenWeb = { push(Route.Web(it)) },
        onSignOut = { scope.launch { app.signOut() } },
      )
    }
    }
    }

    // Each thing on top paints the page colour edge to edge, then keeps its content clear of the bars.
    Box(Modifier.fillMaxSize()) {
      // What is pushed on top of the tabs.
      AnimatedContent(
        targetState = path.lastOrNull()?.let { path.size to it },
        transitionSpec = { Motion.step(forward) },
        label = "route",
      ) { top ->
        if (top != null) {
          Box(
            Modifier
              .fillMaxSize()
              .background(Palette.page)
              // A touch on an empty part of this screen stops here; it never reaches the tabs underneath.
              .pointerInput(Unit) { }
              .then(if (making != null) Modifier.clearAndSetSemantics { } else Modifier)
              .windowInsetsPadding(WindowInsets.safeDrawing),
          ) {
            when (val route = top.second) {
              is Route.Document -> {
                val model = remember(route.id) { documentModel(route.id) }
                DocumentView(
                  model = model,
                  onBack = { back() },
                  onOpen = { push(Route.Document(it)) }, onOpenWeb = { push(Route.Web(it)) },
                  onEdit = { edit(it) },
                )
              }
              Route.Clients -> ClientsView(model = clients, onBack = { back() }, onOpenWeb = { push(Route.Web(it)) }, onCreate = {
                path.clear()
                tab = Tab.Loro
              })
              Route.Chat -> ChatView(model = chat, onClose = { back() })
              is Route.Web ->
                if (route.path == MorePaths.pricesPath) {
                  // His price list. Going back brings the count beside "Mis precios" up to date.
                  val model = remember { MyPricesModel(service = app.service, lang = lang, explain = explain) }
                  MyPricesView(model = model, onBack = {
                    val saved = model.savedCount
                    app.update { me -> me.copy(counts = me.counts.copy(prices = saved)) }
                    back()
                  })
                } else if (route.path == MorePaths.supportPath) {
                  // Writing to the Loro team. Each message says which build and phone it came from.
                  val model = remember {
                    SupportModel(service = app.service, lang = lang, explain = explain, appVersion = AboutThisApp.version(), device = AboutThisApp.device())
                  }
                  SupportView(model = model, onBack = { back() })
                } else {
                  WebScreen(path = route.path, title = WebTitles.title(route.path, w), web = app.service.web, lang = lang, onClose = { back() })
                }
            }
          }
        }
      }

      // Talking with Loro, then the review: one cover for both, so going from one to the other
      // changes its content instead of closing and reopening.
      AnimatedVisibility(
        visible = making != null,
        enter = slideInVertically(Motion.move()) { it } + fadeIn(Motion.move()),
        exit = slideOutVertically(Motion.move()) { it } + fadeOut(Motion.move()),
      ) {
        // Keeps drawing the last thing while the cover slides away.
        var last by remember { mutableStateOf(making) }
        if (making != null) last = making
        Box(Modifier.fillMaxSize().background(Palette.page).pointerInput(Unit) { }.windowInsetsPadding(WindowInsets.safeDrawing)) {
          AnimatedContent(targetState = last, transitionSpec = { Motion.step(true) }, contentKey = { it is Making.Voice }, label = "making") { m ->
            when (m) {
              is Making.Voice -> VoiceView(
                state = m.session.state,
                onKind = { m.session.kind = it },
                actions = VoiceActions(
                  talk = { m.session.talk() },
                  done = { m.session.done() },
                  keyboard = {
                    val said = m.session.state.heard
                    stopMaking()
                    home = home.copy(draft = said)
                  },
                  close = { stopMaking() },
                ),
              )
              is Making.Review -> CreateFlow(
                model = m.model,
                start = m.start,
                onSaved = { id ->
                  if (m.model.editing) {
                    // Back to the document's own page, which reads it again and offers to resend.
                    stopMaking()
                    val page = docModels[id]
                    if (page != null) scope.launch { page.afterEdit(m.wasSent) }
                  } else {
                    stopMaking()
                    home = home.copy(draft = "")
                    tab = Tab.Invoices
                    path.clear()
                    push(Route.Document(id))
                  }
                },
                onClose = { stopMaking() },
              )
              null -> Box(Modifier.fillMaxSize())
            }
          }
        }
      }
    }

    if (byHand) {
      AlertDialog(
        onDismissRequest = { byHand = false },
        containerColor = Palette.surface,
        title = { LoroText(w("¿Qué vas a escribir?", "What are you writing?"), TypeStyle.Heading) },
        text = {
          Column(verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(Space.xs)) {
            LoroButton(w("Una factura", "An invoice"), onClick = {
              byHand = false
              review(CreateStart.ByHand(DocKind.INVOICE))
            }, kind = ButtonKind.Strong, size = com.loroai.app.kit.ButtonSize.Regular)
            LoroButton(w("Un estimado", "An estimate"), onClick = {
              byHand = false
              review(CreateStart.ByHand(DocKind.ESTIMATE))
            }, kind = ButtonKind.Quiet, size = com.loroai.app.kit.ButtonSize.Regular)
          }
        },
        confirmButton = {},
        dismissButton = {
          LoroButton(w("Cancelar", "Cancel"), onClick = { byHand = false }, kind = ButtonKind.Quiet, size = com.loroai.app.kit.ButtonSize.Compact, fill = false)
        },
      )
    }
  }
}
