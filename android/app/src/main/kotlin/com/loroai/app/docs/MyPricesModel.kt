package com.loroai.app.docs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.*

// What the "Mis precios" screen knows: his saved lines, the ones he is changing or adding, the
// common jobs offered for his trades, and what he told Loro to read. Nothing is saved until he
// presses Guardar; removing a saved line is the one thing that goes to the server on its own.
//
// "Guardado" leaves by itself after a moment: the screen waits `noticeMs` and calls
// `dismiss(notice)` (the iPhone model runs that timer itself).

class MyPricesModel(
  val service: LoroService,
  lang: Lang,
  /** Turns a failed call into a sentence. Pass `app::handle` so an ended session signs the app out. */
  private val explain: (Throwable) -> String,
  /** Draws a known list at once (one kept from before); without it the screen shows its loading shape until `load()` answers. */
  preloaded: MyPrices? = null,
  /** Opens on the error page. */
  failed: String? = null,
) {
  /** A sentence above the main button: saved, or why not. */
  data class Notice(val ok: Boolean, val text: String)

  var lang by mutableStateOf(lang)

  var phase: LoadPhase by mutableStateOf<LoadPhase>(if (failed != null) LoadPhase.Failed(failed) else if (preloaded == null) LoadPhase.Loading else LoadPhase.Ready)
    private set

  /** Every line on screen: saved, changed, and not saved yet. Change one with [setLine]. */
  var lines by mutableStateOf<List<PriceLine>>((preloaded?.items ?: emptyList()).map { PriceLine(it) })

  /** The common jobs the server offers for his trades (a description and a unit, never a price). */
  var starters by mutableStateOf<List<PriceStarter>>(preloaded?.starters ?: emptyList())
    private set

  /** What he typed beside a common job, by the job's key. Change one with [setStarterPrice]. */
  var starterPrices by mutableStateOf<Map<String, String>>(emptyMap())

  /** What he typed or dictated for Loro to read. */
  var text by mutableStateOf("")
  var reading by mutableStateOf(false)
    private set
  var readError by mutableStateOf<String?>(null)
    private set

  /** The line open for editing, if any. */
  var editing by mutableStateOf<String?>(null)
    private set
  var saving by mutableStateOf(false)
    private set

  /** The saved line being removed right now. */
  var removing by mutableStateOf<String?>(null)
    private set
  var notice by mutableStateOf<Notice?>(null)
    private set

  /** Guardar was pressed while some lines were incomplete: they now say what they need. */
  var triedSave by mutableStateOf(false)
    private set

  /** How long "Guardado" stays up, in milliseconds. */
  var noticeMs: Long = 2500

  private val w: Words get() = Words(lang)

  // MARK: What the screen shows

  val groups: List<PriceGroup> get() = PricesLogic.groups(lines, lang)

  /** The common jobs not in his list yet. */
  val openStarters: List<PriceStarter> get() = PricesLogic.openStarters(starters, lines)

  /** How many prices he has saved: what "Más" shows beside "Mis precios". */
  val savedCount: Int get() = lines.count { !it.isNew }

  /** What Guardar would send right now. */
  val pending: List<PriceDraft> get() = PricesLogic.drafts(lines, starters, starterPrices)
  val canSave: Boolean get() = !saving && pending.isNotEmpty()
  val canRead: Boolean get() = !reading && PricesLogic.trimmed(text).isNotEmpty()

  /**
   * What a line still needs, once it is fair to say so: after Guardar left it behind, or as soon
   * as he has closed it half-filled.
   */
  fun missing(line: PriceLine): List<PricesLogic.Missing> {
    if (!PricesLogic.changed(line) || PricesLogic.isBlank(line)) return emptyList()
    if (editing == line.id && !triedSave) return emptyList()
    return PricesLogic.missing(line)
  }

  /** The sentence under a common job's price when what's typed there isn't a price. */
  fun starterProblem(starter: PriceStarter): String? {
    val typed = PricesLogic.trimmed(starterPrices[starter.key] ?: "")
    if (typed.isEmpty() || PricesLogic.cents(typed) != null) return null
    return PricesLogic.Missing.PRICE.message(lang)
  }

  // MARK: Loading

  suspend fun load() {
    try {
      val fresh = service.myPrices()
      // A refresh never throws away what he hasn't saved yet.
      lines = PricesLogic.refreshed(lines, fresh.items) { true }
      starters = fresh.starters
      phase = LoadPhase.Ready
    } catch (e: ApiError) {
      val sentence = explain(e)
      // A failed refresh keeps the list; only a first load becomes the error page.
      if (phase != LoadPhase.Ready) phase = LoadPhase.Failed(sentence)
    }
  }

  suspend fun retry() {
    phase = LoadPhase.Loading
    load()
  }

  // MARK: Telling Loro

  /**
   * Sends what he typed or dictated to be read into lines. Nothing is saved: they join the list
   * marked as not saved, for him to check. True when lines were found.
   */
  suspend fun read(): Boolean {
    val said = PricesLogic.trimmed(text)
    if (said.isEmpty() || reading) return false
    reading = true
    readError = null
    try {
      val found = service.readMyPrices(said)
      if (found.none { PricesLogic.trimmed(it.description).isNotEmpty() }) {
        readError = PricesLogic.readFailure(ApiError("not_understood", 422), w)
        return false
      }
      adopt(found)
      text = ""
      return true
    } catch (e: ApiError) {
      // The app hears about every failure (an ended session); the sentence may be this screen's own.
      val general = explain(e)
      readError = PricesLogic.readFailure(e, w) ?: general
      return false
    } finally {
      reading = false
    }
  }

  /** Puts lines Loro read into the list, without doubling a job that's already there. */
  fun adopt(read: List<PriceDraft>) {
    lines = PricesLogic.merge(read, lines, starters)
    notice = null
  }

  // MARK: Editing

  /** Changes one line in place (what the open editor types into). */
  fun setLine(id: String, change: (PriceLine) -> PriceLine) {
    lines = lines.map { if (it.id == id) change(it) else it }
  }

  /** What he typed beside a common job. */
  fun setStarterPrice(key: String, price: String) {
    starterPrices = starterPrices + (key to price)
  }

  /** Opens a line for editing; closes the one that was open. */
  fun edit(id: String) {
    closeEditor()
    editing = id
  }

  /** "Listo" on the open line. A line left completely empty goes away. */
  fun closeEditor() {
    val id = editing
    if (id != null) {
      val line = lines.firstOrNull { it.id == id }
      if (line != null && line.isNew && PricesLogic.isBlank(line)) {
        lines = lines.filter { it.id != id }
      }
    }
    editing = null
  }

  /** "Agregar un precio": a new empty line, open to fill in. Returns its id. */
  fun add(): String {
    closeEditor()
    val line = PriceLine()
    lines = lines + line
    editing = line.id
    notice = null
    return line.id
  }

  /** True when removing this line throws something away on the server, so it's worth asking first. */
  fun asksBeforeRemoving(id: String): Boolean = lines.firstOrNull { it.id == id }?.saved != null

  /** Removes a line: a saved one from the server too; a new one just from the screen. True when it is gone. */
  suspend fun remove(id: String): Boolean {
    if (removing != null) return false
    val line = lines.firstOrNull { it.id == id } ?: return false
    val saved = line.saved
    if (saved != null) {
      removing = id
      try {
        service.deleteMyPrice(saved.id)
      } catch (e: ApiError) {
        notice = Notice(false, explain(e))
        return false
      } finally {
        removing = null
      }
    }
    lines = lines.filter { it.id != id }
    if (editing == id) editing = null
    return true
  }

  // MARK: Saving

  /**
   * Sends every complete, unsaved line and takes the server's list as the truth. Incomplete
   * lines stay on screen and say what they need. True when it was saved.
   */
  suspend fun save(): Boolean {
    val sending = pending
    if (saving || sending.isEmpty()) return false
    saving = true
    notice = null
    try {
      val items = service.saveMyPrices(sending)
      // Complete lines went out; what stays is whatever couldn't be sent yet.
      lines = PricesLogic.refreshed(lines, items) { !PricesLogic.complete(it) }
      starterPrices = starterPrices.filter { (key, price) -> starters.none { it.key == key } || PricesLogic.cents(price) == null }
      val open = editing
      if (open != null && lines.none { it.id == open && PricesLogic.changed(it) }) editing = null
      triedSave = lines.any { PricesLogic.changed(it) }
      notice = Notice(true, w("Guardado", "Saved"))
      return true
    } catch (e: ApiError) {
      notice = Notice(false, explain(e))
      return false
    } finally {
      saving = false
    }
  }

  /** Takes a notice down, if it is still the one showing (the screen calls this when "Guardado" has had its moment). */
  fun dismiss(shown: Notice) {
    if (notice == shown) notice = null
  }
}
