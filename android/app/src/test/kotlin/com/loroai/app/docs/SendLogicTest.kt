package com.loroai.app.docs

import com.loroai.app.create.CreateDraft
import com.loroai.app.create.CreateModel
import com.loroai.app.create.SaveResult
import com.loroai.app.data.*
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

// Editing a saved document, the client's phone and email, sending later and Loro's follow-ups:
// the rules, and the document page's model against a stand-in server (contract:
// loro-edit-schedule-followups-contract.md), including a server that doesn't have them yet.

/** A stand-in server that remembers what it was asked; everything else is the sample's. */
private class SendServer(private val base: SampleService = SampleService()) : LoroService by base {
  var detail: DocDetail = Sample.detail
  var fails: ApiError? = null
  val contacts = ArrayList<Pair<String?, String?>>()
  val scheduled = ArrayList<Pair<String, String>>()
  var cancelled = 0
  val switched = ArrayList<Boolean>()
  val saved = ArrayList<Pair<String, NewDocument>>()

  private fun step() {
    fails?.let { throw it }
  }

  override suspend fun document(id: String): DocDetail = detail

  override suspend fun saveCustomerContact(id: String, phone: String?, email: String?): Customer {
    step()
    contacts.add(phone to email)
    val c = detail.doc.customer
    val next = c.copy(phone = phone ?: c.phone, email = email ?: c.email)
    detail = detail.copy(doc = detail.doc.copy(customer = next))
    return next
  }

  override suspend fun scheduleSend(id: String, at: String, channel: String) {
    step()
    scheduled.add(at to channel)
    detail = detail.copy(doc = detail.doc.copy(scheduledSendAt = at, scheduledChannel = channel))
  }

  override suspend fun cancelSchedule(id: String) {
    step()
    cancelled += 1
    detail = detail.copy(doc = detail.doc.copy(scheduledSendAt = null, scheduledChannel = null))
  }

  override suspend fun setFollowUps(id: String, on: Boolean) {
    step()
    switched.add(on)
    detail = detail.copy(followUps = (detail.followUps ?: FollowUps()).copy(on = on, next = if (on) FollowUps.Next("2027-01-03", "due_soon") else null))
  }

  override suspend fun updateDocument(id: String, body: NewDocument): String {
    step()
    saved.add(id to body)
    return id
  }
}

class SendLogicTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)
  private val utc = ZoneId.of("UTC")
  private val saturday = ZonedDateTime.parse("2026-12-26T15:00:00Z[UTC]")
  private val today = saturday.toLocalDate()

  private fun page(server: LoroService, detail: DocDetail, heard: MutableList<Throwable> = ArrayList()): DocumentModel =
    DocumentModel(id = detail.doc.id, service = server, lang = Lang.ES, explain = { e -> heard.add(e); es.error(e) }, detail = detail)
      .also { it.clock = { saturday } }

  // MARK: Editing

  @Test
  fun whichDocumentsCanBeChanged() {
    val inv = DocKind.INVOICE
    val est = DocKind.ESTIMATE
    assertTrue(EditLogic.canEdit(inv, DocStatus.DRAFT))
    assertTrue("a sent one, until it is paid", EditLogic.canEdit(inv, DocStatus.SENT))
    assertFalse(EditLogic.canEdit(inv, DocStatus.PAID))
    assertFalse(EditLogic.canEdit(inv, DocStatus.VOID))
    assertFalse("an accepted estimate is locked", EditLogic.canEdit(est, DocStatus.ACCEPTED))

    for (kind in listOf(inv, est)) {
      for (status in DocStatus.entries) {
        val offered = DocsLogic.actions(kind, status).all.contains(DocsLogic.Action.EDIT)
        assertEquals("$kind $status: Editar is offered exactly when it can be changed", EditLogic.canEdit(kind, status), offered)
      }
    }
    assertEquals("Editar comes first among the quiet ones on a sent invoice", DocsLogic.Action.EDIT, DocsLogic.actions(inv, DocStatus.SENT).quiet.first())

    assertEquals("Guardada. ¿Se la mandas otra vez?", EditLogic.resendQuestion(inv, es))
    assertEquals("Guardado. ¿Se lo mandas otra vez?", EditLogic.resendQuestion(est, es))
    assertEquals(es.message("closed"), EditLogic.failure(ApiError("closed", 409), inv, es))
    assertEquals(
      "a server from before this says so in words",
      "Cambiar una factura ya enviada todavía no está disponible.", EditLogic.failure(ApiError("not_draft", 409), inv, es),
    )
    assertNull("anything else: the general sentences", EditLogic.failure(ApiError.offline(), inv, es))
  }

  @Test
  fun aSavedDocumentOpensAsADraftToChange() {
    val doc = Sample.detailLate.doc
    val draft = CreateDraft.of(doc)
    assertEquals(doc.kind, draft.kind)
    assertEquals("the client as saved, the number as he would type it", doc.customer.copy(phone = "(301) 555-0100"), draft.customer)
    assertEquals("a client with no number stays without one", "", CreateDraft.of(Sample.detailNoContact.doc).customer.phone)
    assertEquals(listOf("Pintura de sala y comedor, dos manos", "Materiales"), draft.lines.map { it.description })
    assertEquals("prices as he would type them", listOf("1230", "120"), draft.lines.map { it.price })
    assertEquals(listOf("1", "1"), draft.lines.map { it.quantity })
    assertTrue("the details under each title come along", draft.lines[0].detail.startsWith("Servicio de pintura interior"))
    assertTrue("nothing is left to confirm", draft.lines.none { it.needsConfirm })
    assertEquals("Garantía de 1 año en mano de obra.", draft.notes)
    assertEquals("the due days are the ones it was made with: Dec 20 to Jan 4", 15, draft.dueDays)
    assertTrue(draft.taxEnabled)
    assertEquals("6", draft.taxRate)
    assertEquals("MD", draft.state)
    assertEquals(doc.lateFee, draft.lateFee)
    assertEquals(doc.paymentMethods, draft.payment)
    assertEquals(doc.lang, draft.docLang)
    assertFalse("no tax on the plain sample", CreateDraft.of(Sample.doc).taxEnabled)

    val body = draft.newDocument()
    assertEquals("what goes back is the same document", listOf(123_000, 12_000), body.items.map { it.unitPriceCents })
    assertEquals(15, body.dueDays)
    assertEquals(6.0, body.taxRate, 0.0)
  }

  @Test
  fun savingAnEditGoesOverTheSameDocument() = runTest {
    val server = SendServer()
    val model = CreateModel(server, Sample.settings, Lang.ES, draft = CreateDraft.of(Sample.doc), editing = "d1")
    assertTrue(model.editing)
    assertFalse("nothing changed yet: closing doesn't ask", model.hasWork)
    model.draft = model.draft.copy(notes = "Incluye una segunda mano en el pasillo.")
    assertTrue("a change is work that would be lost", model.hasWork)

    val result = model.save()
    assertEquals(SaveResult.Saved("d1"), result)
    assertEquals(1, server.saved.size)
    assertEquals("d1", server.saved[0].first)
    assertEquals("Incluye una segunda mano en el pasillo.", server.saved[0].second.notes)

    // A document that got paid meanwhile: said in words, nothing is saved twice.
    server.fails = ApiError("closed", 409)
    val locked = CreateModel(server, Sample.settings, Lang.ES, draft = CreateDraft.of(Sample.doc), editing = "d1")
    locked.draft = locked.draft.copy(notes = "x")
    val refused = locked.save()
    assertEquals(SaveResult.Refused(listOf(es.message("closed"))), refused)

    // A server from before this, asked to change a sent one.
    server.fails = ApiError("not_draft", 409)
    val old = CreateModel(server, Sample.settings, Lang.ES, draft = CreateDraft.of(Sample.doc), editing = "d1")
    old.draft = old.draft.copy(notes = "y")
    assertEquals(SaveResult.Refused(listOf("Cambiar una factura ya enviada todavía no está disponible.")), old.save())

    // A new document still goes to "create".
    val fresh = CreateModel(SampleService(), Sample.settings, Lang.ES, draft = CreateDraft.of(Sample.doc))
    assertFalse(fresh.editing)
  }

  @Test
  fun afterAnEditThePageOffersToSendAgain() = runTest {
    val server = SendServer()
    val m = page(server, Sample.detail)
    m.afterEdit(wasSent = true)
    assertTrue("it had already gone to the client", m.askResend)
    assertEquals(DocumentModel.Notice(DocumentModel.Notice.Kind.OK, "Guardada"), m.notice)

    val draft = Sample.detail.copy(doc = Sample.doc.copy(status = DocStatus.DRAFT))
    server.detail = draft
    val d = page(server, draft)
    d.afterEdit(wasSent = false)
    assertFalse("a draft has nothing to send again", d.askResend)
  }

  // MARK: The client's phone and email

  @Test
  fun whatTheContactNeeds() {
    assertEquals("contact_missing", ContactLogic.problem("", "  "))
    assertEquals("phone_invalid", ContactLogic.problem("301 555", ""))
    assertEquals("invalid_email", ContactLogic.problem("", "maria@"))
    assertNull("one is enough", ContactLogic.problem("(301) 555-0100", ""))
    assertNull(ContactLogic.problem("", "maria@example.com"))
    assertNull(ContactLogic.problem("+1 301 555 0100", "maria@example.com"))
    assertEquals("a good email doesn't excuse a bad number", "phone_invalid", ContactLogic.problem("12", "maria@example.com"))

    assertTrue(ContactLogic.missing(Customer(name = "Sofía")))
    assertFalse(ContactLogic.missing(Customer(name = "Sofía", email = "s@example.com")))
    assertFalse(ContactLogic.missing(Sample.customer))

    val nobody = Customer(name = "Sofía")
    assertEquals("only what changed is sent, the number as 10 digits", ContactLogic.Change("3015550100", null), ContactLogic.change(nobody, "(301) 555-0100", ""))
    assertEquals(ContactLogic.Change(null, "s@example.com"), ContactLogic.change(nobody, "", " s@example.com "))
    assertTrue("the same number written another way is no change", ContactLogic.change(Sample.customer, "(301) 555-0100", "maria@example.com").nothing)
    assertEquals("an emptied field is cleared", ContactLogic.Change(null, ""), ContactLogic.change(Sample.customer, "+13015550100", ""))

    assertEquals("¿A dónde se la mandamos?", ContactLogic.title(DocKind.INVOICE, es))
    assertEquals("¿A dónde se lo mandamos?", ContactLogic.title(DocKind.ESTIMATE, es))
    assertEquals("Escribe su celular o su correo.", ContactLogic.failure(ApiError("contact_missing", 400), es))
    assertTrue(ContactLogic.failure(ApiError("phone_invalid", 400), es)!!.contains("10 dígitos"))
    assertTrue(ContactLogic.failure(ApiError("failed", 404), es)!!.contains("todavía no está disponible"))
    assertNull(ContactLogic.failure(ApiError.offline(), es))
  }

  @Test
  fun enviarAsksForTheContactFirst() = runTest {
    val server = SendServer()
    server.detail = Sample.detailNoContact
    val m = page(server, Sample.detailNoContact)
    m.startSend()
    assertTrue("no way to reach her: the two fields open, not an error", m.showContact)
    assertFalse(m.showSend)

    assertFalse("nothing typed", m.saveContact())
    assertEquals("Escribe su celular o su correo.", m.contactError)
    m.contactPhone = "301 555"
    assertFalse(m.saveContact())
    assertTrue(server.contacts.isEmpty())

    m.contactPhone = "(301) 555-0177"
    assertTrue(m.saveContact())
    assertEquals(listOf<Pair<String?, String?>>("3015550177" to null), server.contacts)
    assertFalse(m.showContact)
    assertTrue("and the send he asked for goes ahead", m.showSend)
    assertEquals("3015550177", m.doc?.customer?.phone)

    // A client who already has a number goes straight to the ways to send.
    val known = page(SendServer(), Sample.detail)
    known.startSend()
    assertTrue(known.showSend)
    assertFalse(known.showContact)

    // Changing it from the send sheet opens with what is there, and nothing changed asks nothing.
    val same = SendServer()
    val k = page(same, Sample.detail)
    k.askContact(DocumentModel.After.SEND)
    assertEquals("(301) 555-0100", k.contactPhone)
    assertEquals("maria@example.com", k.contactEmail)
    assertTrue(k.saveContact())
    assertTrue("nothing to save", same.contacts.isEmpty())

    // A server that doesn't have it yet says so; his number stays typed.
    val old = SendServer()
    old.detail = Sample.detailNoContact
    old.fails = ApiError("failed", 404)
    val o = page(old, Sample.detailNoContact)
    o.startSend()
    o.contactEmail = "sofia@example.com"
    assertFalse(o.saveContact())
    assertTrue(o.contactError!!.contains("todavía no está disponible"))
    assertEquals("sofia@example.com", o.contactEmail)
    assertTrue(o.showContact)
  }

  // MARK: Sending later

  @Test
  fun theDaysAndTheTimes() {
    val days = LaterLogic.days(today)
    assertEquals(14, days.size)
    assertEquals(today, days.first())
    assertEquals(
      listOf("Hoy", "Mañana", "lun 28 dic", "jue 31 dic", "vie 1 ene"),
      listOf(days[0], days[1], days[2], days[5], days[6]).map { LaterLogic.dayLabel(it, today, Lang.ES) },
    )
    assertEquals(listOf("Today", "Tomorrow", "Mon, Dec 28"), days.take(3).map { LaterLogic.dayLabel(it, today, Lang.EN) })

    assertEquals(
      listOf("12:00 a. m.", "8:00 a. m.", "11:45 a. m.", "12:00 p. m.", "5:15 p. m.", "11:45 p. m."),
      listOf(0, 480, 705, 720, 1035, 1425).map { LaterLogic.timeLabel(it, Lang.ES) },
    )
    assertEquals(listOf("8:00 AM", "5:15 PM"), listOf(480, 1035).map { LaterLogic.timeLabel(it, Lang.EN) })
    assertEquals("a step later", 495, LaterLogic.stepped(480, 1))
    assertEquals("a step earlier", 465, LaterLogic.stepped(480, -1))
    assertEquals("around midnight", 0, LaterLogic.stepped(1425, 1))
    assertEquals(1425, LaterLogic.stepped(0, -1))
    assertEquals(listOf(480, 720, 1020), LaterLogic.quickTimes)

    assertEquals("in the afternoon: tomorrow at 8", today.plusDays(1) to 480, LaterLogic.defaultChoice(saturday))
    assertEquals("in the morning: today at 5", today to 1020, LaterLogic.defaultChoice(ZonedDateTime.parse("2026-12-26T09:10:00Z[UTC]")))

    val newYork = ZoneId.of("America/New_York")
    assertEquals("8:00 in New York is 13:00 UTC in winter", Instant.parse("2026-12-27T13:00:00Z"), LaterLogic.instant(LocalDate.parse("2026-12-27"), 480, newYork))

    val now = saturday.toInstant()
    assertEquals("bad_time", LaterLogic.problem(now.plusSeconds(60), now))
    assertNull(LaterLogic.problem(now.plusSeconds(600), now))
    assertEquals("more than 60 days ahead", "bad_time", LaterLogic.problem(now.plusSeconds(61L * 24 * 3600), now))
    assertNull(LaterLogic.problem(now.plusSeconds(59L * 24 * 3600), now))
  }

  @Test
  fun howAScheduledSendReads() {
    val now = saturday.toInstant()
    assertEquals(
      "one o'clock takes \"a la\"", "Programada: mañana a la 1:00 p. m., por texto",
      LaterLogic.scheduledLine(Sample.detailScheduled.doc, Lang.ES, now, utc),
    )
    assertEquals("Scheduled: tomorrow at 1:00 PM, by text", LaterLogic.scheduledLine(Sample.detailScheduled.doc, Lang.EN, now, utc))
    val later = Sample.doc.copy(kind = DocKind.ESTIMATE, scheduledSendAt = "2026-12-31T22:30:00Z", scheduledChannel = "email")
    assertEquals("Programado: el jue 31 dic a las 10:30 p. m., por correo", LaterLogic.scheduledLine(later, Lang.ES, now, utc))
    assertEquals("on the phone's own clock: 5:30 in New York", "Programado: el jue 31 dic a las 5:30 p. m., por correo", LaterLogic.scheduledLine(later, Lang.ES, now, ZoneId.of("America/New_York")))
    val todayDoc = Sample.doc.copy(scheduledSendAt = "2026-12-26T21:00:00Z", scheduledChannel = "whatsapp")
    assertEquals("Programada: hoy a las 9:00 p. m., por WhatsApp", LaterLogic.scheduledLine(todayDoc, Lang.ES, now, utc))
    assertNull("nothing scheduled, nothing said", LaterLogic.scheduledLine(Sample.doc, Lang.ES, now, utc))
    assertNull("a time that can't be read is not shown", LaterLogic.scheduledLine(Sample.doc.copy(scheduledSendAt = "pronto"), Lang.ES, now, utc))

    assertEquals(listOf("por correo", "por texto", "por WhatsApp", "por texto"), listOf("email", "sms", "whatsapp", null).map { LaterLogic.channelWords(it, es) })
    assertEquals("Listo. Sale mañana a las 8:00 a. m., por texto.", LaterLogic.done(Instant.parse("2026-12-27T08:00:00Z"), "sms", Lang.ES, now, utc))

    val options = DocsLogic.sendOptions(Sample.customer, emailReady = true, smsReady = true, whatsappLoro = true, whatsappShare = "https://wa.me/1", w = es)
    assertEquals(
      "the same ways as now, without his own WhatsApp (that one is a link he taps)",
      listOf(DocsLogic.SendWay.EMAIL, DocsLogic.SendWay.SMS, DocsLogic.SendWay.WHATSAPP_LORO), LaterLogic.ways(options).map { it.way },
    )

    assertTrue(LaterLogic.failure(ApiError("bad_time", 400), es)!!.contains("60 días"))
    assertTrue(LaterLogic.failure(ApiError("no_recipient", 409), es)!!.contains("celular o el correo"))
    assertEquals(es.message("demo"), LaterLogic.failure(ApiError("demo", 409), es))
    assertEquals("Enviar más tarde todavía no está disponible.", LaterLogic.failure(ApiError("failed", 404), es))
    assertEquals("the default of a service that never heard of it", "Esa forma de enviar todavía no está conectada.", LaterLogic.failure(ApiError("setup", 501), es))
    assertNull(LaterLogic.failure(ApiError.offline(), es))
  }

  @Test
  fun schedulingASend() = runTest {
    val server = SendServer()
    val m = page(server, Sample.detail)
    m.openSchedule()
    assertTrue(m.showSchedule)
    assertEquals("it opens on tomorrow at 8", today.plusDays(1) to 480, m.scheduleDay to m.scheduleMinutes)
    assertEquals("and on the first way that works", DocsLogic.SendWay.EMAIL, m.scheduleWay)
    assertTrue(m.canSchedule)

    m.scheduleWay = DocsLogic.SendWay.SMS
    m.scheduleMinutes = LaterLogic.stepped(m.scheduleMinutes, 2)
    assertTrue(m.schedule())
    assertEquals(listOf("2026-12-27T08:30:00Z" to "sms"), server.scheduled)
    assertFalse(m.showSchedule)
    assertEquals(DocumentModel.Notice(DocumentModel.Notice.Kind.OK, "Listo. Sale mañana a las 8:30 a. m., por texto."), m.notice)
    assertEquals("the page now says so", "Programada: mañana a las 8:30 a. m., por texto", LaterLogic.scheduledLine(m.doc!!, Lang.ES, m.nowInstant(), m.zone()))

    // Changing it opens on what was planned.
    m.openSchedule()
    assertEquals(today.plusDays(1) to 510, m.scheduleDay to m.scheduleMinutes)
    assertEquals(DocsLogic.SendWay.SMS, m.scheduleWay)

    // A time that already passed never reaches the server.
    m.scheduleDay = today
    m.scheduleMinutes = 8 * 60
    assertFalse(m.schedule())
    assertEquals(1, server.scheduled.size)
    assertTrue(m.scheduleError!!.contains("todavía no haya pasado"))

    // Cancelling takes it back.
    m.showSchedule = false
    assertTrue(m.cancelSchedule())
    assertEquals(1, server.cancelled)
    assertNull(m.doc?.scheduledSendAt)
    assertEquals("Ya no se manda sola.", m.notice?.text)

    // With nobody to send it to, the contact is asked for first, then the schedule opens.
    val lonely = SendServer()
    lonely.detail = Sample.detailNoContact
    val l = page(lonely, Sample.detailNoContact)
    l.openSchedule()
    assertTrue(l.showContact)
    assertFalse(l.showSchedule)
    l.contactEmail = "sofia@example.com"
    assertTrue(l.saveContact())
    assertTrue("then on to when", l.showSchedule)

    // A server that doesn't have it yet.
    val old = SendServer()
    old.fails = ApiError("failed", 404)
    val o = page(old, Sample.detail)
    o.openSchedule()
    assertFalse(o.schedule())
    assertEquals("Enviar más tarde todavía no está disponible.", o.scheduleError)
    assertTrue("the sheet stays, with what he picked", o.showSchedule)
  }

  // MARK: Follow-ups

  @Test
  fun whatTheFollowUpLineSays() {
    val doc = Sample.doc
    assertEquals("Seguimiento automático", FollowUpLogic.title(es))
    assertEquals(
      "Loro le escribe el 3 de enero: un día antes de que venza.",
      FollowUpLogic.line(FollowUps(on = true, sent = 1, next = FollowUps.Next("2027-01-03", "due_soon")), doc, Lang.ES, today),
    )
    assertEquals(
      "Loro writes to them on January 3: the day before it's due.",
      FollowUpLogic.line(FollowUps(on = true, next = FollowUps.Next("2027-01-03", "due_soon")), doc, Lang.EN, today),
    )
    assertEquals("Loro le escribe mañana: todavía no la ha abierto.", FollowUpLogic.line(FollowUps(next = FollowUps.Next("2026-12-27", "unopened")), doc, Lang.ES, today))
    assertEquals("Loro le escribe hoy: el día que vence.", FollowUpLogic.line(FollowUps(next = FollowUps.Next("2026-12-26", "due")), doc, Lang.ES, today))
    assertEquals("Loro le escribe el 9 de enero: porque sigue sin pagar.", FollowUpLogic.line(FollowUps(next = FollowUps.Next("2027-01-09", "overdue")), doc, Lang.ES, today))
    val estimate = doc.copy(kind = DocKind.ESTIMATE)
    assertEquals("Loro le escribe mañana: todavía no lo ha abierto.", FollowUpLogic.line(FollowUps(next = FollowUps.Next("2026-12-27", "unopened")), estimate, Lang.ES, today))
    assertEquals("Loro le escribe el 29 de enero: antes de que el estimado venza.", FollowUpLogic.line(FollowUps(next = FollowUps.Next("2027-01-29", "expiring")), estimate, Lang.ES, today))
    assertEquals("a step this build doesn't know still reads", "Loro le escribe mañana: para recordárselo.", FollowUpLogic.line(FollowUps(next = FollowUps.Next("2026-12-27", "nudge")), doc, Lang.ES, today))

    assertEquals("Loro ya le escribió 2 veces.", FollowUpLogic.line(FollowUps(on = true, sent = 2), doc, Lang.ES, today))
    assertEquals("Loro ya le escribió una vez.", FollowUpLogic.line(FollowUps(on = true, sent = 1), doc, Lang.ES, today))
    assertEquals("Encendido: Loro le escribe cuando haga falta.", FollowUpLogic.line(FollowUps(on = true), doc, Lang.ES, today))
    assertEquals("off wins over everything", "Apagado: Loro no le escribe a este cliente.", FollowUpLogic.line(FollowUps(on = false, sent = 3, next = FollowUps.Next("2027-01-03", "due")), doc, Lang.ES, today))

    assertTrue("a sent, unpaid document shows the block", FollowUpLogic.shows(Sample.detailScheduled))
    assertFalse("a server that doesn't say: no block", FollowUpLogic.shows(Sample.detail))
    for (status in listOf(DocStatus.DRAFT, DocStatus.PAID, DocStatus.VOID, DocStatus.ACCEPTED)) {
      assertFalse("$status: nothing to follow up", FollowUpLogic.shows(Sample.detailScheduled.copy(doc = Sample.doc.copy(status = status))))
    }

    val answer = LoroJson.decodeFromString(
      DocDetail.serializer(),
      """{"doc":{"id":"d1","kind":"invoice","status":"sent","scheduledSendAt":"2026-12-27T13:00:00.000Z","scheduledChannel":"sms"},
          "followUps":{"on":true,"sent":2,"next":{"on":"2027-01-03","kind":"due_soon"}}}""",
    )
    assertEquals("the server's answer, read as the contract says", FollowUps(true, 2, FollowUps.Next("2027-01-03", "due_soon")), answer.followUps)
    assertEquals("sms", answer.doc.scheduledChannel)
    assertNotNull(LaterLogic.scheduledLine(answer.doc, Lang.ES, saturday.toInstant(), utc))
    val quiet = LoroJson.decodeFromString(DocDetail.serializer(), """{"doc":{"id":"d1"},"followUps":{"on":false,"sent":0,"next":null}}""")
    assertEquals(FollowUps(on = false, sent = 0, next = null), quiet.followUps)
    val before = LoroJson.decodeFromString(DocDetail.serializer(), """{"doc":{"id":"d1"}}""")
    assertNull("a server from before this", before.followUps)
    assertNull(before.doc.scheduledSendAt)
  }

  @Test
  fun switchingFollowUps() = runTest {
    val server = SendServer()
    server.detail = Sample.detailScheduled
    val m = page(server, Sample.detailScheduled)
    assertTrue(m.setFollowUps(false))
    assertEquals(listOf(false), server.switched)
    assertEquals(false, m.detail?.followUps?.on)
    assertNull(m.detail?.followUps?.next)
    assertTrue(m.setFollowUps(true))
    assertEquals(true, m.detail?.followUps?.on)
    assertFalse(m.switchingFollowUps)

    server.fails = ApiError("failed", 404)
    assertFalse(m.setFollowUps(false))
    assertEquals("Cambiar el seguimiento todavía no está disponible.", m.notice?.text)
    assertEquals("it stays as it was", true, m.detail?.followUps?.on)
  }
}
