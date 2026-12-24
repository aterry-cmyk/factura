package com.loroai.app.docs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.*
import kotlinx.coroutines.delay

// What the Facturas tab knows: which side is showing, the filter, the search, the numbers at the
// top and the rows loaded so far. It asks the server one page at a time.
//
// The iPhone model starts its own tasks; here every call to the server is a `suspend fun` the
// screen launches. Typing in the search box only marks a search as due: the screen then calls
// `search()`, which waits for the typing to pause (and is cancelled by the next keystroke).

/** Where a screen that loads one thing stands: nothing yet, showing it, or the sentence for why not. */
sealed class LoadPhase {
  /** First load: nothing to show yet. */
  data object Loading : LoadPhase()
  data object Ready : LoadPhase()
  /** The first load failed; the sentence to show. */
  data class Failed(val sentence: String) : LoadPhase()
}

class DocumentsModel(
  val service: LoroService,
  lang: Lang,
  /** Turns a failed call into a sentence. Pass `app::handle` so an ended session signs the app out. */
  private val explain: (Throwable) -> String,
  /** Draws a known state at once (a list kept from before); without it the screen shows its loading shape until `load()` answers. */
  preloaded: DocList? = null,
  kind: DocKind = DocKind.INVOICE,
  filter: String = "all",
  query: String = "",
  failed: String? = null,
) {
  var lang by mutableStateOf(lang)

  var kind by mutableStateOf(kind)
    private set

  /** The chosen filter chip: all, draft, sent, overdue, paid, void, accepted. */
  var filter by mutableStateOf(DocsLogic.filter(filter, kind))
    private set

  private var queryState by mutableStateOf(query)

  /** What is typed in the search box. Searching waits until typing pauses (see [search]). */
  var query: String
    get() = queryState
    set(value) {
      if (value == queryState) return
      queryState = value
      reloading = true
      searchDue = true
    }

  var phase: LoadPhase by mutableStateOf<LoadPhase>(if (failed != null) LoadPhase.Failed(failed) else if (preloaded == null) LoadPhase.Loading else LoadPhase.Ready)
    private set
  var totals by mutableStateOf(preloaded?.totals ?: DocList.Totals())
    private set
  var rows by mutableStateOf(sideRows(preloaded, kind))
    private set

  /** How many documents match in all, of which `rows` are loaded. */
  var total by mutableStateOf(startTotal(preloaded, kind))
    private set
  var page by mutableStateOf(preloaded?.page ?: 1)
    private set

  /** A new set of rows is on its way (the side, filter or search changed). */
  var reloading by mutableStateOf(false)
    private set
  var loadingMore by mutableStateOf(false)
    private set

  /** A later page failed; shown under the list with a way to try again. */
  var moreError by mutableStateOf<String?>(null)
    private set

  /** The search box changed and nothing has been asked for it yet: the screen should call [search]. */
  var searchDue by mutableStateOf(false)
    private set

  /** How long typing must pause before a search goes out, in milliseconds. */
  var searchDelayMs: Long = 350

  /** Each load gets a number, so a slow answer to an old question can't overwrite a newer one. */
  private var generation = 0

  val hasMore: Boolean get() = rows.size < total
  val searching: Boolean get() = query.trim().isNotEmpty()

  /** A filter or a search is narrowing the list. */
  val filtered: Boolean get() = filter != "all" || searching

  /** Nothing has ever been made on this account, as far as the numbers say. */
  val accountEmpty: Boolean
    get() = totals.owed.count == 0 && totals.collected.count == 0 && totals.drafts == 0 &&
      totals.estimatesOpen.count == 0 && totals.estimatesAccepted.count == 0 && totals.overdue.count == 0

  // MARK: Asking the server

  /** The first load, or a quiet refresh when the list is already showing. */
  suspend fun load() {
    fetchFirstPage(quiet = phase == LoadPhase.Ready)
  }

  /** The refresh button. */
  suspend fun refresh() {
    fetchFirstPage(quiet = true)
  }

  suspend fun retry() {
    phase = LoadPhase.Loading
    fetchFirstPage(quiet = false)
  }

  suspend fun setKind(next: DocKind) {
    if (next == kind) return
    kind = next
    filter = DocsLogic.filter(filter, next)
    restart()
  }

  suspend fun setFilter(key: String) {
    val next = DocsLogic.filter(key, kind)
    if (next == filter) return
    filter = next
    restart()
  }

  /** Rows are about to be replaced: show that, then ask. */
  private suspend fun restart() {
    searchDue = false
    reloading = true
    fetchFirstPage(quiet = true)
  }

  /**
   * Call when [searchDue] turns true or the text changes again (from a `LaunchedEffect` keyed on
   * [query], so a new keystroke cancels the wait): asks once typing has paused.
   */
  suspend fun search() {
    if (!searchDue) return
    delay(searchDelayMs)
    if (!searchDue) return
    fetchFirstPage(quiet = true)
  }

  private suspend fun fetchFirstPage(quiet: Boolean) {
    generation += 1
    val mine = generation
    searchDue = false
    moreError = null
    try {
      val list = service.documents(kind, filter, query.trim(), 1)
      if (mine != generation) return
      totals = list.totals
      rows = list.docs
      total = maxOf(list.total, list.docs.size)
      page = 1
      phase = LoadPhase.Ready
    } catch (e: ApiError) {
      if (mine != generation) return
      val sentence = explain(e)
      // A refresh that fails keeps what is on screen; only a first load turns into the error page.
      if (quiet && phase == LoadPhase.Ready) moreError = sentence else phase = LoadPhase.Failed(sentence)
    } finally {
      // Also when the screen went away mid-load: nothing is left "on its way" (unless the search
      // box changed meanwhile and its own load is about to start).
      if (mine == generation && !searchDue) reloading = false
    }
  }

  /** The next page, when the list is scrolled to its end. */
  suspend fun loadMore() {
    if (phase != LoadPhase.Ready || !hasMore || loadingMore || reloading) return
    loadingMore = true
    moreError = null
    val mine = generation
    try {
      val list = service.documents(kind, filter, query.trim(), page + 1)
      if (mine != generation) return
      val known = rows.map { it.id }.toSet()
      val fresh = list.docs.filter { !known.contains(it.id) }
      rows = rows + fresh
      page += 1
      // An empty page means the end, whatever the count said.
      total = if (fresh.isEmpty()) rows.size else maxOf(list.total, rows.size)
    } catch (e: ApiError) {
      if (mine != generation) return
      moreError = explain(e)
    } finally {
      loadingMore = false
    }
  }

  private companion object {
    /** A preloaded list may hold both sides; only this side's rows are shown. */
    fun sideRows(preloaded: DocList?, kind: DocKind): List<DocRow> = (preloaded?.docs ?: emptyList()).filter { it.kind == kind }

    fun startTotal(preloaded: DocList?, kind: DocKind): Int {
      val all = preloaded?.docs ?: emptyList()
      val mine = sideRows(preloaded, kind)
      // When the list held both sides, only this side's rows count.
      return if (mine.size == all.size) maxOf(preloaded?.total ?: 0, mine.size) else mine.size
    }
  }
}
