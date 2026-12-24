package com.loroai.app.docs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.*
import kotlinx.coroutines.delay

// A conversation with Loro in text. Nothing is kept on the server: the app holds the turns (per
// page being asked about) and sends the last twenty with every question.

class ChatModel(
  val service: LoroService,
  /** The page Loro is being asked about, as the web names it: "/", "/documents", "/documents/<id>"… */
  path: String = "/",
  lang: Lang,
  /** Only used to tell the app about an ended session (pass `app::handle`); the chat has its own sentences. */
  private val explain: (Throwable) -> String,
  /** `turns`, `suggestions` and `answering` draw a known state at once. */
  turns: List<ChatTurn> = emptyList(),
  suggestions: List<String> = emptyList(),
  answering: Boolean = false,
  draft: String = "",
  error: String? = null,
) {
  var lang by mutableStateOf(lang)

  var path by mutableStateOf(path)
    private set

  /** Each page keeps its own conversation while the app is open. */
  private var memory by mutableStateOf<Map<String, List<ChatTurn>>>(if (turns.isEmpty()) emptyMap() else mapOf(path to turns))
  private var suggestionsByPath by mutableStateOf<Map<String, List<String>>>(if (suggestions.isEmpty()) emptyMap() else mapOf(path to suggestions))

  private var draftState by mutableStateOf(draft.take(DocsLogic.CHAT_LIMIT))

  /** What is being typed. Never longer than Loro reads (2,000 characters). */
  var draft: String
    get() = draftState
    set(value) {
      draftState = value.take(DocsLogic.CHAT_LIMIT)
    }

  /** A question is with Loro. */
  var busy by mutableStateOf(answering)
    private set

  /** Why the last question didn't get an answer. */
  var error by mutableStateOf<String?>(error)
    private set

  /** The answer being shown word by word (its turn's id), and how many words are out so far. */
  var revealing by mutableStateOf<String?>(null)
    private set
  var revealedWords by mutableStateOf(0)
    private set

  /** Show answers all at once (the phone is set to remove animations). */
  var instant: Boolean = false

  /** How fast an answer appears. */
  var wordsPerSecond: Double = 25.0

  val turns: List<ChatTurn> get() = memory[path] ?: emptyList()
  val suggestions: List<String> get() = suggestionsByPath[path] ?: emptyList()
  val canSend: Boolean get() = !busy && DocsLogic.question(draft) != null
  private val w: Words get() = Words(lang)

  /** What to show for a turn: all of it, or the words out so far while it is being revealed. */
  fun text(turn: ChatTurn): String =
    if (turn.id == revealing) DocsLogic.words(turn.text, revealedWords) else turn.text

  /** Ask about another page: its own conversation and suggestions come back. */
  suspend fun use(next: String) {
    if (next == path) return
    path = next
    error = null
    loadSuggestions()
  }

  /** The questions Loro offers for this page. Quietly none when they can't be fetched. */
  suspend fun loadSuggestions() {
    if (suggestionsByPath[path] != null) return
    val asked = path
    try {
      val found = service.chatSuggestions(asked)
      suggestionsByPath = suggestionsByPath + (asked to found)
    } catch (_: ApiError) {
      // No suggestions is fine: the box is still there.
    }
  }

  /**
   * Sends what is typed, or the suggestion that was tapped. True when Loro answered; false when
   * there was nothing to send or it failed (then the question is back in the box, with the reason).
   */
  suspend fun send(message: String? = null): Boolean {
    if (busy) return false
    val question = DocsLogic.question(message ?: draft) ?: return false
    val asked = path
    val before = memory[asked] ?: emptyList()
    val mine = ChatTurn("user", question)
    if (message == null) draft = ""
    error = null
    remember(before + mine, asked)
    busy = true
    var settled = false
    val reply: String? = try {
      val r = service.chat(asked, (before + mine).takeLast(SENT))
      settled = true
      r
    } catch (e: ApiError) {
      settled = true
      busy = false
      // As on the web: the question goes back into the box, and the reason shows above it.
      remember(before, asked)
      if (draft.isEmpty()) draft = question
      if (e.signedOut) explain(e)
      error = DocsLogic.chatError(e, w)
      null
    } finally {
      if (!settled) {
        // The chat was closed while Loro was thinking: put things back as they were, quietly.
        busy = false
        remember(before, asked)
        if (draft.isEmpty()) draft = question
      }
    }
    if (reply == null) return false
    val answer = ChatTurn("assistant", reply)
    busy = false
    remember(before + mine + answer, asked)
    reveal(answer)
    return true
  }

  /** Forget this page's conversation. */
  fun clear() {
    if (busy) return
    memory = memory - path
    revealing = null
    error = null
  }

  private fun remember(turns: List<ChatTurn>, path: String) {
    memory = memory + (path to turns.takeLast(KEPT))
  }

  /**
   * Shows an answer a word at a time. The server sends answers whole today; when it streams, the
   * words will arrive here as they come and this is the only place that changes.
   */
  private suspend fun reveal(turn: ChatTurn) {
    val total = DocsLogic.wordCount(turn.text)
    if (instant || total <= 1 || wordsPerSecond <= 0) return
    revealing = turn.id
    revealedWords = 1
    val pause = (1000.0 / wordsPerSecond).toLong()
    try {
      while (revealedWords < total && revealing == turn.id) {
        delay(pause)
        revealedWords += 1
      }
    } finally {
      // Also when the chat was closed mid-answer: the whole answer is there next time.
      if (revealing == turn.id) revealing = null
    }
  }

  companion object {
    /** How many turns a page's conversation keeps, and how many go to Loro with each question. */
    const val KEPT = 40
    const val SENT = 20
  }
}
