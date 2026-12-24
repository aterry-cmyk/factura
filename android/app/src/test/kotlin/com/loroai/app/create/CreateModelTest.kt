package com.loroai.app.create

import com.loroai.app.data.Answer
import com.loroai.app.data.ApiError
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.NewDocument
import com.loroai.app.data.PriceDraft
import com.loroai.app.data.PriceSource
import com.loroai.app.data.PriceUnit
import com.loroai.app.data.Sample
import com.loroai.app.data.Words
import com.loroai.app.data.message
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The model of the create flow against a stand-in server, held to the iPhone app's checks
// (native/Sources/LoroChecks/CreateChecks.swift, `createModelChecks`; and the model half of
// `reviewPriceChecks` in PricesChecks.swift).

class CreateModelTest {
  private val es = Lang.ES
  private val job = "Factura para Juan por pintar la cocina dos mil doscientos"

  private fun make(vararg replies: Any): Pair<CreateModel, Scripted> {
    val s = Scripted()
    s.replies.addAll(replies)
    return CreateModel(s, Sample.settings, es) to s
  }

  private fun CreateModel.name(value: String) {
    draft = draft.copy(customer = draft.customer.copy(name = value))
  }

  // Too little: nothing is sent.
  @Test
  fun tooLittle() = runTest {
    val (m, s) = make()
    val out = m.understand(" Hola Loro ", chosenKind = null, spoken = true)
    assertEquals("model: two spoken words are too little", CreateOutcome.TooLittle("Necesito un poco más. Dime el cliente, el trabajo y el precio."), out)
    assertTrue("model: too little sends nothing", s.parseCalls.isEmpty())
    assertEquals(CreatePhase.Stopped(out), m.phase)
    assertTrue("model: the on-screen line for too little", m.notice.startsWith("Solo escuché «Hola Loro»."))
    assertTrue("model: too little clears the words", m.draft.transcript.isEmpty())
    val none = m.understand("", chosenKind = null, spoken = true)
    assertEquals("model: nothing heard", CreateOutcome.TooLittle("No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio."), none)
  }

  // Typed text needs three characters, not three words.
  @Test
  fun typedNeedsThreeCharacters() = runTest {
    val (m, s) = make(parsed(customer = "Juan", prices = listOf(20_000)))
    val out = m.understand("Juan \$200", chosenKind = null, spoken = false)
    assertEquals("model: two typed words are sent, without answers", listOf(ParseCall("Juan \$200", null)), s.parseCalls)
    assertTrue("model: two typed words can be a job", out is CreateOutcome.Ready)
    val (m2, s2) = make()
    val short = m2.understand("ok", chosenKind = null, spoken = false)
    assertEquals("model: two typed characters are too little", CreateOutcome.TooLittle("Necesito un poco más. Dime el cliente, el trabajo y el precio."), short)
    assertTrue(s2.parseCalls.isEmpty())
    assertEquals("typed: the same line is shown on screen", "Necesito un poco más. Dime el cliente, el trabajo y el precio.", m2.notice)
  }

  // Not a job (spoken only).
  @Test
  fun notAJob() = runTest {
    val (m, s) = make(parsed(customer = "", prices = listOf(0)))
    val out = m.understand("Hola Loro cómo estás hoy", chosenKind = null, spoken = true)
    assertEquals("model: a spoken greeting isn't a job", CreateOutcome.TooLittle("No escuché un trabajo. Dime el cliente, el trabajo y el precio."), out)
    assertEquals("model: it was asked", 1, s.parseCalls.size)
    assertTrue("model: and the screen says so", m.notice.startsWith("No escuché un trabajo en «Hola Loro cómo estás hoy»."))
    assertTrue("model: nothing opens for no job", m.draft.lines.isEmpty() && m.draft.transcript.isEmpty())
    assertEquals(CreatePhase.Stopped(out), m.phase)
    val (typed, _) = make(parsed(customer = "", prices = listOf(0)))
    assertTrue("model: typed text isn't judged that way", typed.understand("Hola Loro cómo estás hoy", chosenKind = null, spoken = false) is CreateOutcome.Ready)
  }

  // Straight to the draft.
  @Test
  fun straightToTheDraft() = runTest {
    val (m, _) = make(parsed(kind = "estimate", customer = "Juan", prices = listOf(220_000, 35_000)))
    val out = m.understand("  $job  ", chosenKind = null, spoken = true)
    val summary = "Listo. Un estimado para Juan: Trabajo 1, \$2,200; Trabajo 2, \$350. Total: \$2,550."
    assertEquals("model: ready, with Loro's summary", CreateOutcome.Ready(summary), out)
    assertEquals(summary, m.summary)
    assertEquals("model: the draft is on screen", CreatePhase.Review, m.phase)
    assertEquals(DocKind.ESTIMATE, m.draft.kind)
    assertEquals("Juan", m.draft.customer.name)
    assertEquals(2, m.draft.lines.size)
    assertEquals("model: keeps the words", job, m.draft.transcript)
    assertEquals("model: keeps the model", NewDocument.AI(model = "m", promptVersion = "v"), m.draft.ai)
    assertTrue(m.spoken)
    assertTrue("model: a complete draft can be saved", m.canContinue && m.hasWork)
    m.setKind(DocKind.INVOICE)
    assertEquals(DocKind.INVOICE, m.draft.kind)
    assertTrue("model: switching kind says the summary again", m.summary.startsWith("Listo. Una factura para Juan:"))
  }

  // The kind picked on screen wins.
  @Test
  fun chosenKindWins() = runTest {
    val (m, _) = make(parsed(kind = "invoice", customer = "Juan", prices = listOf(1000)))
    m.understand(job, chosenKind = DocKind.ESTIMATE, spoken = false)
    assertEquals("model: the chosen kind wins", DocKind.ESTIMATE, m.draft.kind)
    assertEquals(DocKind.ESTIMATE, m.chosenKind)
  }

  // Questions, then the second pass with only the answered ones.
  @Test
  fun questionsThenSecondPass() = runTest {
    val first = parsed(customer = "Juan", prices = listOf(220_000), questions = listOf("¿Cuántas manos?", "¿Incluye techo?"))
    val second = parsed(customer = "Juan", prices = listOf(220_000, 5000))
    val (m, s) = make(first, second)
    val out = m.understand(job, chosenKind = null, spoken = false)
    assertEquals("model: the first pass asks", CreateOutcome.Questions(first.questions), out)
    assertEquals(CreatePhase.Questions, m.phase)
    assertEquals(first.questions, m.questions)
    assertTrue("model: nothing is shown until the questions are done", m.draft.lines.isEmpty())
    val done = m.answer(listOf(Answer("¿Cuántas manos?", " Dos "), Answer("¿Incluye techo?", "")))
    assertEquals(2, s.parseCalls.size)
    assertEquals("model: the second pass sends the same words", job, s.parseCalls[1].transcript)
    assertEquals("model: …with only the answered question", listOf(Answer("¿Cuántas manos?", "Dos")), s.parseCalls[1].answers)
    assertTrue("model: the second pass is ready", done is CreateOutcome.Ready)
    assertEquals(CreatePhase.Review, m.phase)
    assertEquals("model: the second pass is what's shown", 2, m.draft.lines.size)
  }

  // Nothing answered: the first pass is used as it is.
  @Test
  fun nothingAnswered() = runTest {
    val first = parsed(customer = "Juan", prices = listOf(220_000), questions = listOf("¿Cuántas manos?"))
    val (m, s) = make(first)
    m.understand(job, chosenKind = null, spoken = false)
    val done = m.skipQuestions()
    assertEquals("model: no answers, no second request", 1, s.parseCalls.size)
    assertEquals("model: the first pass is shown", CreateOutcome.Ready("Listo. Una factura para Juan: Trabajo 1, \$2,200. Total: \$2,200."), done)
    assertEquals(1, m.draft.lines.size)
  }

  // The second pass fails: the questions stay.
  @Test
  fun secondPassFails() = runTest {
    val first = parsed(customer = "Juan", prices = listOf(220_000), questions = listOf("¿Cuántas manos?"))
    val (m, _) = make(first, ApiError("ai_failed", 502))
    m.understand(job, chosenKind = null, spoken = false)
    val out = m.answer(listOf(Answer("¿Cuántas manos?", "Dos")))
    assertEquals("model: a failed second pass keeps the questions", CreateOutcome.Failed("Algo salió mal. Inténtalo otra vez."), out)
    assertEquals(CreatePhase.Questions, m.phase)
    assertEquals("model: …and says why", "Algo salió mal. Inténtalo otra vez.", m.questionError)
    // An answer with no first pass behind it has nothing to work from.
    val (fresh, _) = make()
    assertEquals(CreateOutcome.Failed("Algo salió mal. Inténtalo otra vez."), fresh.answer(listOf(Answer("x", "y"))))
  }

  // Failures, in the web's words.
  @Test
  fun failures() = runTest {
    suspend fun fail(e: ApiError): Pair<CreateOutcome, CreateModel> {
      val (m, _) = make(e)
      return m.understand(job, chosenKind = null, spoken = false) to m
    }
    var (out, m) = fail(ApiError("limit_ai", 402))
    assertEquals("model: a plan limit is explained", CreateOutcome.Failed("Llegaste al límite de pedidos al asistente de tu plan este mes. Puedes escribir la factura a mano."), out)
    assertEquals("model: stopped", CreatePhase.Stopped(out), m.phase)
    assertEquals("model: the error is kept", "limit_ai", m.lastError?.code)
    out = fail(ApiError("trial_over", 402)).first
    assertEquals("model: trial over", CreateOutcome.Failed(Words(es).message("trial_over")), out)
    out = fail(ApiError("not_understood", 422)).first
    assertEquals("model: not understood", CreateOutcome.Failed("No entendí los conceptos. Dilo otra vez con cada cosa y su precio, o escríbelos tú."), out)
    out = fail(ApiError("ai_failed", 502)).first
    assertEquals("model: anything else is the web's general line", CreateOutcome.Failed("Algo salió mal. Inténtalo otra vez."), out)
    out = fail(ApiError.offline()).first
    assertEquals("model: offline says so", CreateOutcome.Failed("No hay conexión. Revisa tu internet e intenta otra vez."), out)
    val last = fail(ApiError("ai_setup", 501))
    out = last.first
    m = last.second
    assertEquals("model: AI not set up", CreateOutcome.NotSetUp("Loro no está conectado todavía. Mientras tanto, puedes escribir los conceptos tú."), out)
    m.startByHand()
    assertEquals("model: from there, by hand", CreatePhase.Review, m.phase)
    assertEquals(1, m.draft.lines.size)
    assertEquals("model: by hand keeps the words", job, m.draft.transcript)
  }

  // By hand.
  @Test
  fun byHand() = runTest {
    val (m, s) = make()
    m.startByHand(DocKind.ESTIMATE)
    assertEquals("by hand: straight to review", CreatePhase.Review, m.phase)
    assertEquals(DocKind.ESTIMATE, m.draft.kind)
    assertTrue(m.summary.isEmpty())
    assertEquals("by hand: one line", 1, m.draft.lines.size)
    val line = m.draft.lines[0]
    assertTrue("by hand: one empty typed line", line.isBlank && line.quantity == "1" && line.source == PriceSource.TYPED && line.confirmed)
    assertNull("by hand: no model wrote it", m.draft.ai)
    assertFalse("by hand: nothing to save yet", m.canContinue)
    assertFalse("by hand: nothing to lose yet", m.hasWork)
    assertEquals("by hand: says what's missing", "Falta el nombre del cliente.", m.problems.reason)
    val refused = m.save()
    assertTrue("by hand: saving too early is refused", refused is SaveResult.Refused)
    refused as SaveResult.Refused
    assertTrue("by hand: …in words", refused.sentences.isNotEmpty() && refused.message.contains("Falta el nombre del cliente."))
    assertTrue("by hand: nothing was sent", s.saved.isEmpty())
    m.name("Ana")
    m.draft = m.draft.withLine(line.id) { it.copy(description = "Baño completo") }
    m.draft = m.draft.setPrice(line.id, "8,500")
    assertTrue("by hand: filled in, it can be saved", m.canContinue && m.hasWork)
    val ok = m.save()
    assertEquals("by hand: saved", SaveResult.Saved("doc-1"), ok)
    assertEquals("doc-1", m.savedId)
    assertFalse(m.canContinue)
    assertFalse(m.hasWork)
    assertEquals(1, s.saved.size)
    assertEquals("by hand: what was sent is the draft's body", m.draft.newDocument(), s.saved[0])
    assertNull(s.saved[0].ai)
    assertEquals(850_000, s.saved[0].items[0].unitPriceCents)
    m.save()
    assertEquals("saving twice doesn't make two documents", 1, s.saved.size)
  }

  // Saving what Loro wrote: suggested prices first.
  @Test
  fun savingWhatLoroWrote() = runTest {
    val (m, s) = make(Sample.parsed)
    m.understand(Sample.transcript, chosenKind = null, spoken = true)
    // The sample asks one question; skipping it shows the first pass.
    m.skipQuestions()
    assertFalse("save: waits for suggested prices", m.canContinue)
    assertTrue(m.problems.unconfirmed)
    assertEquals("Confirma o cambia los precios sugeridos para continuar.", m.problems.reason)
    val early = m.save()
    assertEquals("save: refused with the reason", SaveResult.Refused(listOf("Confirma o cambia los precios sugeridos para continuar.")), early)
    assertTrue("save: nothing sent", s.saved.isEmpty())
    assertEquals("save: the reason is kept", listOf("Confirma o cambia los precios sugeridos para continuar."), m.saveErrors)
    // Changing the draft clears the old reasons (the review screen does this on iPhone).
    m.draft = m.draft.setConfirmed(m.draft.lines[1].id, true)
    m.clearSaveErrors()
    assertTrue("save: confirmed, it can go", m.canContinue && m.saveErrors.isEmpty())
    // The server refuses: its checks come back in Spanish.
    s.saveFails = ApiError("invalid", 400, listOf("customer.email: That email doesn't look right.", "payment: Choose at least one way to get paid.", "odd: Something new."))
    var result = m.save()
    assertEquals("save: a 400's errors, in words", SaveResult.Refused(listOf("Ese correo no se ve bien.", "Escoge por lo menos una forma de pago.", "Something new.")), result)
    assertNull("save: still a draft after a refusal", m.savedId)
    assertFalse(m.saving)
    assertEquals(3, m.saveErrors.size)
    s.saveFails = ApiError("limit_documents", 402)
    result = m.save()
    assertEquals("save: a plan limit is explained", "Llegaste al límite de facturas de tu plan este mes. Mira tu uso en Mi cuenta.", (result as SaveResult.Refused).message)
    s.saveFails = ApiError("save_failed", 500)
    result = m.save()
    assertEquals("save: anything else is the general line", SaveResult.Refused(listOf("Algo salió mal. Inténtalo otra vez.")), result)
    s.saveFails = ApiError.offline()
    result = m.save()
    assertEquals("save: offline says so", SaveResult.Refused(listOf("No hay conexión. Revisa tu internet e intenta otra vez.")), result)
    s.saveFails = null
    result = m.save()
    assertEquals("save: then it works", SaveResult.Saved("doc-1"), result)
    assertEquals(NewDocument.AI(model = "sample", promptVersion = "sample"), s.saved.first().ai)
    assertTrue(m.saveErrors.isEmpty())
  }

  // Saved clients. (On iPhone the model starts the lookup itself; here the review screen runs
  // `customerNameChanged()` when it opens and whenever the name changes.)
  @Test
  fun savedClients() = runTest {
    val (m, s) = make(parsed(customer = "María", prices = listOf(1000)))
    s.found = listOf(Sample.customer)
    m.understand("Factura para María cien", chosenKind = null, spoken = false)
    m.customerNameChanged()
    assertEquals("clients: the heard name is looked up", listOf(Sample.customer), m.suggestions)
    assertEquals(listOf(Sample.customer), m.visibleSuggestions)
    m.pick(Sample.customer)
    val c = m.draft.customer
    assertEquals("clients: a pick fills all four fields", "María Fernanda Rodríguez", c.name)
    assertEquals("Restaurante La Esquina", c.company)
    assertEquals("maria@example.com", c.email)
    assertEquals("(301) 555-0100", c.phone)
    assertTrue("clients: and the suggestions go away", m.suggestions.isEmpty())
    assertTrue(m.problems.isEmpty)
    // The lookup that follows the pick finds him again, but he is already the client on screen.
    m.customerNameChanged()
    assertTrue("clients: the one already picked isn't offered again", m.visibleSuggestions.isEmpty())
    m.name("M")
    m.customerNameChanged()
    assertTrue("clients: one letter isn't looked up", m.suggestions.isEmpty())
    m.name("Mar")
    m.customerNameChanged()
    assertEquals("clients: typing a name looks it up a moment later", listOf(Sample.customer), m.suggestions)
  }

  // An outcome obtained elsewhere.
  @Test
  fun adopt() {
    val (m, _) = make()
    m.adopt(CreateOutcome.Failed("x"))
    assertEquals("adopt: a failure stops the flow", CreatePhase.Stopped(CreateOutcome.Failed("x")), m.phase)
    m.adopt(CreateOutcome.Ready("Listo."))
    assertEquals("adopt: ready opens the review", CreatePhase.Review, m.phase)
    assertEquals("Listo.", m.summary)
    val (q, _) = make()
    val asked = parsed(customer = "Juan", prices = listOf(100), questions = listOf("¿Cuántas manos?")).questions
    q.adopt(CreateOutcome.Questions(asked))
    assertEquals("adopt: questions open the questions", CreatePhase.Questions, q.phase)
    assertEquals(asked, q.questions)
  }

  // "Guardar como mi precio", from the review.
  @Test
  fun saveAsMyPrice() = runTest {
    val server = Scripted()
    val draft = CreateDraft(Sample.settings, es).copy(
      lines = listOf(
        CreateDraft.Line(description = "Pintar la cocina", price = "2200", source = PriceSource.SAID),
        CreateDraft.Line(description = "Gabinetes", price = "845", source = PriceSource.CATALOG),
      ),
    )
    val m = CreateModel(server, Sample.settings, es, draft = draft)
    val first = m.draft.lines[0]
    val second = m.draft.lines[1]
    assertNull("save as my price: nothing until it's pressed", m.priceSave(first))
    assertNull(m.saveAsMyPrice(second.id))
    assertTrue("save as my price: a line that doesn't offer it sends nothing", server.savedPrices.isEmpty() && m.priceSave(second) == null)
    assertEquals(PriceSave.State.Saved, m.saveAsMyPrice(first.id))
    assertEquals(
      "save as my price: sends the one line",
      listOf(listOf(PriceDraft(description = "Pintar la cocina", unit = PriceUnit.JOB, unitPriceCents = 220_000))),
      server.savedPrices,
    )
    assertEquals("save as my price: and says saved", PriceSave.State.Saved, m.priceSave(first))
    assertNull(m.saveAsMyPrice(first.id))
    assertEquals("save as my price: can't be sent again as it is", 1, server.savedPrices.size)
    m.draft = m.draft.setPrice(first.id, "2400")
    assertNull("save as my price: a changed price can be saved again", m.priceSave(m.draft.lines[0]))
    server.priceFails = ApiError.offline()
    m.saveAsMyPrice(first.id)
    assertEquals("save as my price: a failure says why", PriceSave.State.Failed("No hay conexión. Revisa tu internet e intenta otra vez."), m.priceSave(m.draft.lines[0]))
    assertEquals(ApiError.offline(), m.lastError)
    server.priceFails = ApiError("setup", 501)
    m.saveAsMyPrice(first.id)
    assertEquals("save as my price: not connected says so", PriceSave.State.Failed("Mis precios todavía no está conectado."), m.priceSave(m.draft.lines[0]))
    server.priceFails = ApiError("save_failed", 500)
    m.saveAsMyPrice(first.id)
    assertEquals("save as my price: anything else", PriceSave.State.Failed("No se pudo guardar el precio. Intenta otra vez."), m.priceSave(m.draft.lines[0]))
    server.priceFails = null
    m.saveAsMyPrice(first.id)
    assertEquals("save as my price: and trying again works", PriceSave.State.Saved, m.priceSave(m.draft.lines[0]))
    assertEquals(listOf(PriceDraft(description = "Pintar la cocina", unit = PriceUnit.JOB, unitPriceCents = 240_000)), server.savedPrices.last())
    assertEquals("save as my price: the document itself isn't touched", draft.setPrice(first.id, "2400"), m.draft)
  }
}
