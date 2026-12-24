package com.loroai.app.onboarding

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.PriceStarter
import com.loroai.app.data.Words
import com.loroai.app.data.error

/** The state of the prices step ("¿Cuánto cobras?"). */
class SetupPricesModel(
  val service: LoroService,
  /** Draws the step already loaded with these common jobs. */
  starters: List<PriceStarter>? = null,
  /** Draws the step already loaded with these lines. */
  lines: List<SetupPriceLine>? = null,
  text: String = "",
  /** Draws the step without the common jobs. */
  loadFailed: Boolean = false,
) {
  enum class Load { IDLE, LOADING, READY, FAILED }

  /** Whether the common jobs have been asked for, and how that went. */
  var load by mutableStateOf(if (loadFailed) Load.FAILED else if (starters != null || lines != null) Load.READY else Load.IDLE)
    private set

  /** The common jobs, then whatever Loro read or he added. */
  var lines by mutableStateOf(lines ?: (starters ?: emptyList()).map { SetupPriceLine.of(it) })

  /** What he typed or dictated for Loro to read. */
  var text by mutableStateOf(text)
  var reading by mutableStateOf(false)
    private set
  var readError by mutableStateOf<String?>(null)
    private set
  var saving by mutableStateOf(false)
    private set
  var saveError by mutableStateOf<String?>(null)
    private set

  /** Called with any failed call, so the app can notice an ended session. */
  var onError: ((Throwable) -> Unit)? = null

  val busy: Boolean get() = load == Load.LOADING || reading || saving
  val canRead: Boolean get() = !reading && !Setup.blank(text)

  /** Asks for the common jobs of the trades he picked. Once: coming back to the step keeps what he typed. */
  suspend fun loadStarters() {
    if (load != Load.IDLE) return
    load = Load.LOADING
    try {
      val mine = service.myPrices()
      val have = lines.map { SetupPrices.key(it.description, it.unit) }.toSet()
      lines = mine.starters.map { SetupPriceLine.of(it) }.filter { !have.contains(SetupPrices.key(it.description, it.unit)) } + lines
      load = Load.READY
    } catch (e: ApiError) {
      // Without them the step still works: he can tell Loro, or add a price by hand.
      onError?.invoke(e)
      load = Load.FAILED
    }
  }

  /** Sends what he typed or dictated to be read into lines. Nothing is saved yet. True when lines were found. */
  suspend fun read(lang: Lang): Boolean {
    val said = text.trim()
    if (said.isEmpty() || reading) return false
    reading = true
    readError = null
    try {
      val found = service.readMyPrices(said)
      if (found.none { !Setup.blank(it.description) }) {
        readError = SetupPrices.readFailure(ApiError("not_understood", 422), lang)
        return false
      }
      lines = SetupPrices.merge(found, lines)
      text = ""
      return true
    } catch (e: ApiError) {
      onError?.invoke(e)
      readError = SetupPrices.readFailure(e, lang)
      return false
    } finally {
      reading = false
    }
  }

  /** "Agregar un precio": an empty line to type. Returns its id. */
  fun add(): String {
    val line = SetupPriceLine()
    lines = lines + line
    return line.id
  }

  fun remove(id: String) {
    lines = lines.filter { it.id != id }
  }

  /** Changes one line (its price, its description, its unit). */
  fun change(id: String, edit: (SetupPriceLine) -> SetupPriceLine) {
    lines = lines.map { if (it.id == id) edit(it) else it }
  }

  /** Saves the complete lines. True when the setup can move on: saved, or nothing to save. */
  suspend fun save(lang: Lang): Boolean {
    if (saving) return false
    val sending = SetupPrices.drafts(lines)
    saveError = null
    if (sending.isEmpty()) return true
    saving = true
    try {
      service.saveMyPrices(sending)
      return true
    } catch (e: ApiError) {
      onError?.invoke(e)
      val w = Words(lang)
      val why = if (e.notSetUp) w("Tus precios todavía no se pueden guardar aquí.", "Your prices can't be saved here yet.") else w.error(e)
      saveError = why + " " + w("Intenta otra vez, o toca Saltar y ponlos después en Más › Mis precios.", "Try again, or tap Skip and add them later in More › My prices.")
      return false
    } finally {
      saving = false
    }
  }
}
