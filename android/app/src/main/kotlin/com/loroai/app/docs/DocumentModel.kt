package com.loroai.app.docs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.*
import java.io.IOException

// One document's page: the document, what was just done to it, and what is in flight.
// Every action asks the server, says in words how it went, and reads the document again.
// Each action returns whether it worked, so the screen can give the matching feel in the hand
// (the iPhone model does the haptics itself; a model here has no Android in it).

class DocumentModel(
  val id: String,
  val service: LoroService,
  lang: Lang,
  /** Turns a failed call into a sentence. Pass `app::handle` so an ended session signs the app out. */
  private val explain: (Throwable) -> String,
  /** Draws a known document at once (the result of a save). */
  detail: DocDetail? = null,
  failed: String? = null,
  showSend: Boolean = false,
  askShared: Boolean = false,
  notice: DocumentModel.Notice? = null,
  /** The business has a logo on the server (`settings.hasLogo`): the sheet asks for it. */
  private val hasLogo: Boolean = false,
) {
  /** What just happened, in words. */
  data class Notice(val kind: Kind, val text: String) {
    enum class Kind { OK, WARN, BAD }
  }

  var lang by mutableStateOf(lang)

  var phase: LoadPhase by mutableStateOf<LoadPhase>(if (failed != null) LoadPhase.Failed(failed) else if (detail == null) LoadPhase.Loading else LoadPhase.Ready)
    private set
  var detail by mutableStateOf(detail)
    private set

  /** The action waiting on the server, if any. Everything else is disabled meanwhile. */
  var busy by mutableStateOf<DocsLogic.Action?>(null)
    private set

  /** The way of sending that is in flight. */
  var sending by mutableStateOf<DocsLogic.SendWay?>(null)
    private set

  var notice by mutableStateOf(notice)

  /** The ways to send are showing. */
  var showSend by mutableStateOf(showSend)

  /** His own WhatsApp was opened for a draft: ask whether it went out. */
  var askShared by mutableStateOf(askShared)

  private val w: Words get() = Words(lang)

  val doc: Doc? get() = detail?.doc
  val working: Boolean get() = busy != null || sending != null

  val plan: DocsLogic.ActionPlan
    get() {
      val d = doc ?: return DocsLogic.ActionPlan(null, null, emptyList(), null)
      return DocsLogic.actions(d.kind, d.status)
    }

  val sendOptions: List<DocsLogic.SendOption>
    get() {
      val d = detail ?: return emptyList()
      return DocsLogic.sendOptions(d.doc.customer, d.emailReady, d.smsReady, d.whatsappLoro, d.whatsappShare, w)
    }

  // MARK: Reading

  suspend fun load() {
    try {
      detail = service.document(id)
      phase = LoadPhase.Ready
    } catch (e: ApiError) {
      // A failed re-read keeps the document on screen; only a first load becomes the error page.
      val sentence = explain(e)
      if (detail == null) phase = LoadPhase.Failed(sentence)
    }
  }

  suspend fun retry() {
    phase = LoadPhase.Loading
    load()
  }

  /** The logo's bytes (PNG or JPG) for the sheet; null until they arrive, or when there is none. */
  var logo by mutableStateOf<ByteArray?>(null)
    private set

  /**
   * Fetches the business's logo once. A business without one is never asked for it, and a logo
   * that doesn't come is no error: the sheet shows the business's initials instead.
   */
  suspend fun loadLogo() {
    if (!hasLogo || logo != null) return
    try {
      logo = service.logo()
    } catch (_: ApiError) {
      // The initials stand in.
    }
  }

  // MARK: Doing

  /** Sends by email, text or Loro's WhatsApp. True when it went out. */
  suspend fun send(way: DocsLogic.SendWay): Boolean {
    val channel = way.channel ?: return false
    val d = doc ?: return false
    if (working) return false
    sending = way
    notice = null
    try {
      service.send(id, channel)
      showSend = false
      notice = Notice(Notice.Kind.OK, w(if (d.kind == DocKind.INVOICE) "Enviada" else "Enviado", "Sent"))
      load()
      return true
    } catch (e: ApiError) {
      val soft = e.code == "setup" || e.code == "no_recipient" || e.code == "demo"
      // The app hears about every failure (an ended session); the sentence may be this screen's own.
      val general = explain(e)
      notice = Notice(if (soft) Notice.Kind.WARN else Notice.Kind.BAD, DocsLogic.sendFailure(e.code, way, d.customer.name, w) ?: general)
      return false
    } finally {
      sending = null
    }
  }

  /** His own WhatsApp was opened with the message written. A draft isn't "sent" until he says so. */
  fun openedOwnWhatsApp() {
    showSend = false
    if (doc?.status == DocStatus.DRAFT) askShared = true
  }

  /** "Sí, ya se la mandé": the draft becomes sent, recorded as shared from his own WhatsApp. */
  suspend fun confirmShared(): Boolean {
    val done = w(if (doc?.kind == DocKind.ESTIMATE) "Marcado como enviado" else "Marcada como enviada", "Marked as sent")
    val ok = setStatus(DocStatus.SENT, "whatsapp", DocsLogic.Action.SEND, done)
    if (phase == LoadPhase.Ready && doc?.status != DocStatus.DRAFT) askShared = false
    return ok
  }

  /** A plain status change: paid, unpaid, accepted, void. True when the server took it. */
  suspend fun perform(action: DocsLogic.Action): Boolean {
    val status = action.status ?: return false
    val d = doc ?: return false
    val f = d.kind == DocKind.INVOICE
    val done = when (action) {
      DocsLogic.Action.MARK_PAID -> w("Marcada pagada", "Marked paid")
      DocsLogic.Action.MARK_UNPAID -> w("Marcada no pagada", "Marked unpaid")
      DocsLogic.Action.MARK_ACCEPTED -> w("Marcado aceptado", "Marked accepted")
      DocsLogic.Action.VOID -> w(if (f) "Anulada" else "Anulado", "Voided")
      else -> ""
    }
    return setStatus(status, null, action, done)
  }

  private suspend fun setStatus(status: DocStatus, via: String?, action: DocsLogic.Action, done: String): Boolean {
    if (working) return false
    busy = action
    notice = null
    try {
      service.setStatus(id, status, via)
      notice = Notice(Notice.Kind.OK, done)
      load()
      return true
    } catch (e: ApiError) {
      notice = Notice(Notice.Kind.BAD, explain(e))
      return false
    } finally {
      busy = null
    }
  }

  /** Estimate → a new draft invoice. Returns the new invoice's id; null when it failed. */
  suspend fun convert(): String? {
    if (working) return null
    busy = DocsLogic.Action.CONVERT
    notice = null
    try {
      val newId = service.convert(id)
      load()
      return newId
    } catch (e: ApiError) {
      notice = Notice(Notice.Kind.BAD, explain(e))
      return null
    } finally {
      busy = null
    }
  }

  /**
   * The client's link, ready to hand out. A draft has no client page, so sharing its link is what
   * sends it out: the draft becomes "sent" first (as on the web). Null when that failed.
   */
  suspend fun linkToShare(): String? {
    val d = detail ?: return null
    if (working) return null
    if (d.doc.status != DocStatus.DRAFT) return d.publicUrl
    busy = DocsLogic.Action.COPY_LINK
    notice = null
    try {
      service.setStatus(id, DocStatus.SENT, null)
      load()
      return d.publicUrl
    } catch (e: ApiError) {
      notice = Notice(Notice.Kind.BAD, explain(e))
      return null
    } finally {
      busy = null
    }
  }

  fun linkCopied() {
    notice = Notice(Notice.Kind.OK, w("Enlace copiado", "Link copied"))
  }

  /** "<number>.pdf", safe as a file's name. */
  val pdfName: String
    get() {
      val number = doc?.number ?: ""
      val name = if (number.isEmpty()) "documento" else number.replace("/", "-").replace("\\", "-")
      return "$name.pdf"
    }

  /**
   * Gets the PDF and hands its bytes to `save` (the screen writes the file and opens it: that part
   * needs the phone, so it isn't here). True when it was saved; otherwise the notice says why.
   */
  suspend fun downloadPdf(save: suspend (name: String, bytes: ByteArray) -> Unit): Boolean {
    if (doc == null || working) return false
    busy = DocsLogic.Action.PDF
    notice = null
    try {
      val data = service.pdf(id)
      if (data.isEmpty()) throw ApiError("bad_reply")
      save(pdfName, data)
      return true
    } catch (e: ApiError) {
      notice = Notice(Notice.Kind.BAD, explain(e))
      return false
    } catch (e: IOException) {
      notice = Notice(Notice.Kind.BAD, w.generic)
      return false
    } finally {
      busy = null
    }
  }

  /** Something on the phone refused (no app can open a link or a PDF): the sentence to show. */
  fun couldNotOpen() {
    notice = Notice(Notice.Kind.BAD, w("No hay una app en este teléfono para abrir eso.", "There's no app on this phone to open that."))
  }
}
