package com.loroai.app.docs

import com.loroai.app.data.*
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The documents screens' models. The first test is the end of the iPhone app's DocsChecks.swift
// ("the models start from what they are given"); the rest check what the models do when asked,
// against the stand-in server.

class DocsModelsTest {
  private val explain: (Throwable) -> String = { Words(Lang.ES).error(it) }
  private val offline = "No hay conexión. Revisa tu internet e intenta otra vez."

  @Test
  fun theModelsStartFromWhatTheyAreGiven() {
    val docs = DocumentsModel(SampleService(), Lang.ES, explain, preloaded = Sample.list, kind = DocKind.ESTIMATE, filter = "overdue")
    assertTrue("a preloaded list shows only its side", docs.rows.all { it.kind == DocKind.ESTIMATE } && docs.rows.size == 2)
    assertEquals("a filter the side doesn't have becomes all", "all", docs.filter)
    assertTrue("ready, nothing more to load", docs.phase == LoadPhase.Ready && !docs.hasMore)
    assertTrue("not empty, not filtered", !docs.accountEmpty && !docs.filtered)
    assertEquals("nothing preloaded: loading", LoadPhase.Loading, DocumentsModel(SampleService(), Lang.ES, explain).phase)

    val doc = DocumentModel("d1", SampleService(), Lang.ES, explain, detail = Sample.detail)
    assertEquals("a sent invoice's page", DocsLogic.Action.MARK_PAID, doc.plan.primary)
    assertEquals(3, doc.sendOptions.size)
    assertEquals("no detail: loading", LoadPhase.Loading, DocumentModel("d1", SampleService(), Lang.ES, explain).phase)

    val chat = ChatModel(SampleService(), "/documents", Lang.ES, explain, turns = Sample.chat)
    chat.draft = "a".repeat(2_100)
    assertEquals("the box holds 2,000 characters", 2_000, chat.draft.length)
    assertTrue("the conversation it was given", chat.turns.size == 2 && chat.canSend)
    chat.clear()
    assertTrue("Borrar forgets", chat.turns.isEmpty())
  }

  // MARK: The list

  @Test
  fun theListLoadsSwitchesSidesAndPages() = runTest {
    val m = DocumentsModel(SampleService(), Lang.ES, explain)
    m.load()
    assertEquals(LoadPhase.Ready, m.phase)
    assertTrue("the invoices side first", m.rows.isNotEmpty() && m.rows.all { it.kind == DocKind.INVOICE })
    assertEquals(Sample.list.totals, m.totals)

    m.setFilter("overdue")
    assertEquals("overdue", m.filter)
    assertTrue(m.filtered)
    m.setKind(DocKind.ESTIMATE)
    assertEquals("a filter the other side doesn't have becomes all", "all", m.filter)
    assertTrue(m.rows.all { it.kind == DocKind.ESTIMATE })
    assertFalse(m.reloading)

    // The stand-in says there are more than it gives: the next page brings nothing new, which is the end.
    assertTrue(m.hasMore)
    val before = m.rows.size
    m.loadMore()
    assertEquals("no row twice", before, m.rows.size)
    assertFalse("an empty page means the end", m.hasMore)
    assertFalse(m.loadingMore)
  }

  @Test
  fun searchingWaitsForTypingToPause() = runTest {
    val m = DocumentsModel(SampleService(), Lang.ES, explain, preloaded = Sample.list)
    m.search()
    assertFalse("nothing typed, nothing asked", m.reloading)
    m.query = "juan"
    assertTrue("typing marks a search as due", m.searchDue && m.reloading && m.searching && m.filtered)
    m.search()
    assertFalse(m.searchDue)
    assertFalse(m.reloading)
    assertEquals(LoadPhase.Ready, m.phase)
    m.query = "juan"
    assertFalse("the same text again is no new search", m.searchDue)
  }

  @Test
  fun aFailedListSaysWhyAndARefreshKeepsWhatIsThere() = runTest {
    val down = DocumentsModel(SampleService(failWith = ApiError.offline()), Lang.ES, explain)
    down.load()
    assertEquals("a failed first load is the error page", LoadPhase.Failed(offline), down.phase)

    val kept = DocumentsModel(SampleService(failWith = ApiError.offline()), Lang.ES, explain, preloaded = Sample.list)
    kept.refresh()
    assertEquals("a failed refresh keeps the list", LoadPhase.Ready, kept.phase)
    assertEquals(offline, kept.moreError)
    assertTrue(kept.rows.isNotEmpty())
  }

  // MARK: One document

  @Test
  fun sendingSaysHowItWent() = runTest {
    val m = DocumentModel("d1", SampleService(), Lang.ES, explain, detail = Sample.detail, showSend = true)
    assertFalse("his own WhatsApp is a link, not a send", m.send(DocsLogic.SendWay.WHATSAPP_MINE))
    assertTrue(m.send(DocsLogic.SendWay.EMAIL))
    assertEquals(DocumentModel.Notice(DocumentModel.Notice.Kind.OK, "Enviada"), m.notice)
    assertFalse("the sheet closes", m.showSend)
    assertNull(m.sending)

    val noPhone = DocumentModel("d1", SampleService(failWith = ApiError("no_recipient", 409)), Lang.ES, explain, detail = Sample.detail)
    assertFalse(noPhone.send(DocsLogic.SendWay.SMS))
    assertEquals(DocumentModel.Notice(DocumentModel.Notice.Kind.WARN, "Este cliente no tiene celular."), noPhone.notice)
    assertFalse(noPhone.working)

    val down = DocumentModel("d1", SampleService(failWith = ApiError.offline()), Lang.ES, explain, detail = Sample.detail)
    assertFalse(down.send(DocsLogic.SendWay.EMAIL))
    assertEquals("other failures use the general words", DocumentModel.Notice(DocumentModel.Notice.Kind.BAD, offline), down.notice)
    assertEquals("a failed re-read keeps the document", LoadPhase.Ready, down.phase)
  }

  @Test
  fun statusChangesAndTheLink() = runTest {
    val m = DocumentModel("d1", SampleService(), Lang.ES, explain, detail = Sample.detail)
    assertTrue(m.perform(DocsLogic.Action.MARK_PAID))
    assertEquals("Marcada pagada", m.notice?.text)
    assertFalse("sending isn't a status change", m.perform(DocsLogic.Action.SEND))
    assertEquals("a sent document's link is ready as it is", Sample.detail.publicUrl, m.linkToShare())
    m.linkCopied()
    assertEquals("Enlace copiado", m.notice?.text)
    assertEquals(Sample.detail.doc.id, m.convert())
    assertEquals("F-0012.pdf", m.pdfName)

    val refused = DocumentModel("d1", SampleService(failWith = ApiError("not_allowed", 409)), Lang.ES, explain, detail = Sample.detail)
    assertFalse(refused.perform(DocsLogic.Action.VOID))
    assertEquals(DocumentModel.Notice.Kind.BAD, refused.notice?.kind)
    assertNull(refused.busy)
    assertNull(refused.convert())
  }

  @Test
  fun aDraftSharedFromHisOwnWhatsAppBecomesSentWhenHeSaysSo() = runTest {
    val draft = Sample.detail.copy(doc = Sample.doc.copy(status = DocStatus.DRAFT))
    val m = DocumentModel("d1", SampleService(), Lang.ES, explain, detail = draft, showSend = true)
    assertEquals(DocsLogic.Action.SEND, m.plan.primary)
    m.openedOwnWhatsApp()
    assertTrue("a draft asks whether it went out", m.askShared && !m.showSend)
    assertTrue(m.confirmShared())
    assertEquals("Marcada como enviada", m.notice?.text)
    assertFalse("the question goes away once it is sent", m.askShared)

    val sent = DocumentModel("d1", SampleService(), Lang.ES, explain, detail = Sample.detail)
    sent.openedOwnWhatsApp()
    assertFalse("a document already sent doesn't ask", sent.askShared)
  }

  @Test
  fun thePdfIsHandedOverOnlyWhenThereIsOne() = runTest {
    // The stand-in has no PDF (no bytes): that is a failure, said in words, and nothing is saved.
    val m = DocumentModel("d1", SampleService(), Lang.ES, explain, detail = Sample.detail)
    var saved = 0
    assertFalse(m.downloadPdf { _, _ -> saved += 1 })
    assertEquals(0, saved)
    assertEquals(DocumentModel.Notice.Kind.BAD, m.notice?.kind)
    assertNull(m.busy)
  }

  // MARK: Clients

  @Test
  fun clientsLoadAndSearch() = runTest {
    val m = ClientsModel(SampleService(), Lang.ES, explain)
    assertEquals(LoadPhase.Loading, m.phase)
    m.load()
    assertEquals(LoadPhase.Ready, m.phase)
    assertEquals(Sample.clients.size, m.shown.size)
    m.query = "maria"
    assertEquals(listOf("c3"), m.shown.map { it.id })

    val down = ClientsModel(SampleService(failWith = ApiError.offline()), Lang.ES, explain)
    down.load()
    assertEquals(LoadPhase.Failed(offline), down.phase)
    val kept = ClientsModel(SampleService(failWith = ApiError.offline()), Lang.ES, explain, clients = Sample.clients)
    kept.load()
    assertEquals("a failed refresh keeps the list", LoadPhase.Ready, kept.phase)
  }

  // MARK: Chat

  @Test
  fun aQuestionGetsItsAnswer() = runTest {
    val chat = ChatModel(SampleService(), "/", Lang.ES, explain)
    chat.loadSuggestions()
    assertEquals(Sample.suggestions, chat.suggestions)
    assertFalse("nothing typed, nothing sent", chat.send())
    assertTrue("a suggestion is sent as it is", chat.send(Sample.suggestions[0]))
    assertEquals(2, chat.turns.size)
    assertTrue(chat.turns[0].mine && !chat.turns[1].mine)
    assertEquals("once shown word by word, the whole answer is there", Sample.chat[1].text, chat.text(chat.turns[1]))
    assertNull(chat.revealing)
    assertFalse(chat.busy)
    assertNull(chat.error)

    chat.draft = "  ¿Y la de Juan?  "
    assertTrue(chat.canSend)
    assertTrue(chat.send())
    assertEquals("the box empties when what was typed goes out", "", chat.draft)
    assertEquals("¿Y la de Juan?", chat.turns[2].text)
    assertEquals(4, chat.turns.size)

    chat.use("/documents")
    assertTrue("each page keeps its own conversation", chat.turns.isEmpty())
    chat.use("/")
    assertEquals(4, chat.turns.size)
  }

  @Test
  fun aFailedTurnIsRolledBackWithTheQuestionBackInTheBox() = runTest {
    val chat = ChatModel(SampleService(failWith = ApiError("loro_failed", 502)), "/", Lang.ES, explain, turns = Sample.chat)
    chat.draft = "¿Qué sigue?"
    assertFalse(chat.send())
    assertEquals("the conversation is as it was", Sample.chat, chat.turns)
    assertEquals("the question goes back into the box", "¿Qué sigue?", chat.draft)
    assertEquals("Loro no pudo responder. Intenta de nuevo.", chat.error)
    assertFalse(chat.busy)

    val limited = ChatModel(SampleService(failWith = ApiError("limit_ai", 402)), "/", Lang.ES, explain)
    assertFalse(limited.send("¿Cuánto me deben?"))
    assertTrue("a suggestion that failed goes into the box too", limited.draft == "¿Cuánto me deben?" && limited.turns.isEmpty())
    assertTrue(limited.error?.startsWith("Llegaste al límite") == true)
  }
}
