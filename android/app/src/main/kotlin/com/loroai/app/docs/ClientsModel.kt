package com.loroai.app.docs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.*

// Every client, with what they owe or have paid. A client's own page is still a web page.

class ClientsModel(
  val service: LoroService,
  lang: Lang,
  /** Turns a failed call into a sentence. Pass `app::handle` so an ended session signs the app out. */
  private val explain: (Throwable) -> String,
  /** Draws a known list at once (a list kept from before). */
  clients: List<ClientCard>? = null,
  query: String = "",
  failed: String? = null,
) {
  var lang by mutableStateOf(lang)

  var phase: LoadPhase by mutableStateOf<LoadPhase>(if (failed != null) LoadPhase.Failed(failed) else if (clients == null) LoadPhase.Loading else LoadPhase.Ready)
    private set
  var clients by mutableStateOf<List<ClientCard>>(clients ?: emptyList())
    private set
  var query by mutableStateOf(query)

  /** The clients that match what is typed; all of them when nothing is. */
  val shown: List<ClientCard> get() = DocsLogic.search(clients, query)

  suspend fun load() {
    try {
      clients = service.clients()
      phase = LoadPhase.Ready
    } catch (e: ApiError) {
      // A failed refresh keeps the list; only a first load becomes the error page.
      val sentence = explain(e)
      if (phase != LoadPhase.Ready) phase = LoadPhase.Failed(sentence)
    }
  }

  suspend fun retry() {
    phase = LoadPhase.Loading
    load()
  }
}
