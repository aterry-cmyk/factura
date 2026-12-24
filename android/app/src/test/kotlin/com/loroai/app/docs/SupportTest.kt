package com.loroai.app.docs

import com.loroai.app.data.*
import com.loroai.app.kit.LoroMood
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

// Más → Soporte, check for check the iPhone app's support checks: the rules, the wire format of
// the contract (POST and GET /api/support), and the screen's model against a stand-in server,
// including a server that doesn't have support yet.

/** A stand-in server that remembers what was sent to support; everything else is the sample's. */
private class SupportServer(private val base: SampleService = SampleService()) : LoroService by base {
  var list: List<SupportTicket> = Sample.tickets
  var listFails: ApiError? = null
  var sendFails: ApiError? = null
  val sent = ArrayList<NewTicket>()
  var loads = 0

  override suspend fun supportTickets(): List<SupportTicket> {
    loads += 1
    listFails?.let { throw it }
    return list
  }

  override suspend fun sendSupport(ticket: NewTicket): SupportSent {
    sendFails?.let { throw it }
    sent.add(ticket)
    val number = "S-00" + (12 + sent.size)
    list = listOf(SupportTicket(id = "n${sent.size}", number = number, topic = ticket.topic, message = ticket.message, status = "open", createdAt = "2026-12-24T18:00:00Z")) + list
    return SupportSent(ok = true, id = "n${sent.size}", number = number)
  }
}

class SupportTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)
  private val noon = Instant.parse("2026-12-24T18:00:00Z")
  private val utc = ZoneId.of("UTC")

  private fun model(server: LoroService, heard: MutableList<Throwable> = ArrayList(), preloaded: List<SupportTicket>? = null) = SupportModel(
    service = server, lang = Lang.ES,
    explain = { e -> heard.add(e); es.error(e) },
    appVersion = "2.0 (2017)", device = "Google Pixel 7 · Android 15",
    preloaded = preloaded, now = { noon },
  )

  // MARK: The rules

  @Test
  fun whatAMessageNeeds() {
    assertEquals("nothing written", "message_missing", SupportLogic.problem(""))
    assertEquals("four letters aren't enough", "message_missing", SupportLogic.problem("  hola  "))
    assertNull("five are", SupportLogic.problem("ayuda"))
    assertNull("spaces around don't count against it", SupportLogic.problem("  " + "a".repeat(2000) + "\n"))
    assertEquals("message_long", SupportLogic.problem("a".repeat(2001)))
    assertFalse("only spaces: nothing to send", SupportLogic.hasText("   \n"))
    assertTrue("one letter is something: Enviar says what's missing", SupportLogic.hasText(" a "))
    assertEquals("counted the way the server counts: an emoji is two", 2, SupportLogic.length("😀"))

    assertNull("the counter stays away while there is room", SupportLogic.counter("a".repeat(1799), es))
    assertEquals("and shows near the end", "1,800 de 2,000", SupportLogic.counter("a".repeat(1800), es))
    assertEquals("2,001 of 2,000", SupportLogic.counter("a".repeat(2001), en))
    assertTrue(SupportLogic.overLimit("a".repeat(2001)))
    assertFalse(SupportLogic.overLimit("a".repeat(2000)))
    assertEquals(listOf("7", "850", "1,850", "12,345", "1,000,000"), listOf(7, 850, 1850, 12345, 1_000_000).map { SupportLogic.grouped(it) })
  }

  @Test
  fun theTopicsAndHowATicketReads() {
    assertEquals(listOf("problem", "question", "idea"), SupportLogic.Topic.entries.map { it.raw })
    assertEquals(listOf("Problema", "Pregunta", "Idea"), SupportLogic.Topic.entries.map { SupportLogic.topicName(it, es) })
    assertEquals(listOf("Problem", "Question", "Idea"), SupportLogic.Topic.entries.map { SupportLogic.topicName(it, en) })
    assertEquals("an unknown topic reads as a problem", SupportLogic.Topic.PROBLEM, SupportLogic.Topic.of("billing"))
    assertEquals("¿Qué estabas haciendo y qué pasó?", SupportLogic.placeholder(SupportLogic.Topic.PROBLEM, es))
    assertEquals("the example follows the kind of message", "What would you like Loro to do?", SupportLogic.placeholder(SupportLogic.Topic.IDEA, en))

    assertEquals(listOf("Abierto", "Respondido", "Cerrado"), listOf("open", "answered", "closed").map { SupportLogic.statusName(it, es) })
    assertEquals(listOf("Open", "Answered", "Closed"), listOf("open", "answered", "closed").map { SupportLogic.statusName(it, en) })
    assertEquals("a status the app doesn't know is still open", "Abierto", SupportLogic.statusName("waiting", es))
    assertEquals(
      "waiting is amber, an answer green, closed quiet",
      listOf(SupportLogic.Tone.WAIT, SupportLogic.Tone.GOOD, SupportLogic.Tone.NEUTRAL, SupportLogic.Tone.WAIT),
      listOf("open", "answered", "closed", "waiting").map { SupportLogic.statusTone(it) },
    )

    assertEquals("Problema · S-0012", SupportLogic.label(Sample.tickets[0], es))
    assertEquals("Idea · S-0009", SupportLogic.label(Sample.tickets[1], en))
    assertEquals("no number yet: just the word", "Pregunta", SupportLogic.label(SupportTicket(topic = "question"), es))
  }

  @Test
  fun theDayOnHisOwnClock() {
    assertEquals("Hoy", SupportLogic.whenText("2026-12-24T09:00:00Z", Lang.ES, noon, utc))
    assertEquals("Today", SupportLogic.whenText("2026-12-24T09:00:00.123Z", Lang.EN, noon, utc))
    assertEquals("Ayer", SupportLogic.whenText("2026-12-23T23:59:00Z", Lang.ES, noon, utc))
    assertEquals("22 dic", SupportLogic.whenText("2026-12-22T15:10:00Z", Lang.ES, noon, utc))
    assertEquals("Dec 22", SupportLogic.whenText("2026-12-22T15:10:00Z", Lang.EN, noon, utc))
    assertEquals("another year says which", "30 dic 2025", SupportLogic.whenText("2025-12-30T15:10:00Z", Lang.ES, noon, utc))
    // 02:30 UTC on the 24th is still the evening of the 23rd in New York.
    val newYork = ZoneId.of("America/New_York")
    assertEquals("Ayer", SupportLogic.whenText("2026-12-24T02:30:00Z", Lang.ES, noon, newYork))
    assertEquals("no date, no words", "", SupportLogic.whenText("", Lang.ES, noon, utc))
    assertEquals("", SupportLogic.whenText("pronto", Lang.ES, noon, utc))
  }

  @Test
  fun whatTheAppSaysAboutItself() {
    assertEquals("2.0 (2017)", SupportLogic.appVersion("2.0", 2017))
    assertEquals("(7)", SupportLogic.appVersion(null, 7))
    assertEquals("2.0", SupportLogic.appVersion("2.0", null))
    assertEquals("nothing known, nothing said", "", SupportLogic.appVersion(" ", 0))

    assertEquals("Google Pixel 7 · Android 15", SupportLogic.device("Google", "Pixel 7", "15"))
    assertEquals("the maker isn't said twice", "samsung SM-S911U · Android 14", SupportLogic.device("samsung", "samsung SM-S911U", "14"))
    assertEquals("a lower-case maker gets its capital", "Motorola moto g power · Android 13", SupportLogic.device("motorola", "moto g power", "13"))
    assertEquals("nothing known about the phone", "Android", SupportLogic.device(null, null, null))

    val body = SupportLogic.body("  No me deja enviar la factura.  ", SupportLogic.Topic.QUESTION, "2.0 (2017)", "Google Pixel 7 · Android 15")
    assertEquals("the words go without the spaces around them", "No me deja enviar la factura.", body.message)
    assertEquals("question", body.topic)
    assertEquals("Más → Soporte", body.screen)
    assertEquals("2.0 (2017)", body.appVersion)
    assertEquals("Google Pixel 7 · Android 15", body.device)
    val long = SupportLogic.body("Un mensaje.", SupportLogic.Topic.PROBLEM, "v".repeat(60), "d".repeat(120))
    assertEquals("the server's limits: 40 and 80", listOf(40, 80), listOf(long.appVersion?.length, long.device?.length))
  }

  // MARK: The contract's wire format

  @Test
  fun whatGoesToTheServerAndWhatComesBack() {
    val body = SupportLogic.body("No me deja enviar.", SupportLogic.Topic.PROBLEM, "2.0 (2017)", "Google Pixel 7 · Android 15")
    assertEquals(
      """{"message":"No me deja enviar.","topic":"problem","screen":"Más → Soporte","appVersion":"2.0 (2017)","device":"Google Pixel 7 · Android 15"}""",
      LoroJson.encodeToString(NewTicket.serializer(), body),
    )
    assertEquals(
      "what the app doesn't know is left out, not sent empty",
      """{"message":"Una idea.","topic":"idea","screen":"Más → Soporte"}""",
      LoroJson.encodeToString(NewTicket.serializer(), SupportLogic.body("Una idea.", SupportLogic.Topic.IDEA, "", " ")),
    )

    val sent = LoroJson.decodeFromString(SupportSent.serializer(), """{"ok":true,"id":"6f1c","number":"S-0012"}""")
    assertEquals("S-0012", sent.number)
    assertEquals("6f1c", sent.id)

    val tickets = LoroJson.decodeFromString(
      ListSerializer(SupportTicket.serializer()),
      """[{"id":"a","number":"S-0012","topic":"problem","message":"No llegó","status":"answered","reply":"Ya está","createdAt":"2026-12-22T15:10:00Z","answeredAt":"2026-12-22T17:42:00Z","extra":1},
          {"id":"b","number":"S-0009","topic":"idea","message":"Fotos","status":"open","reply":"","createdAt":"2026-12-18T21:03:00Z","answeredAt":null},
          {"id":"c","message":"Solo lo necesario"}]""",
    )
    assertEquals(listOf("answered", "open", "open"), tickets.map { it.status })
    assertEquals("Ya está", tickets[0].reply)
    assertNull("not answered yet", tickets[1].answeredAt)
    assertEquals("a ticket with a missing extra still shows", "Problema", SupportLogic.label(tickets[2], es))

    val shown = SupportLogic.ticket(sent, body, noon)
    assertEquals("his words and the server's number, open, dated now", listOf("6f1c", "S-0012", "problem", "No me deja enviar.", "open", "2026-12-24T18:00:00Z"), listOf(shown.id, shown.number, shown.topic, shown.message, shown.status, shown.createdAt))
    val thirty = (1..30).map { SupportTicket(id = "t$it") }
    val added = SupportLogic.adding(shown, thirty)
    assertEquals("on top, and never longer than the server's own list", listOf(30, "6f1c", "t29"), listOf(added.size, added.first().id, added.last().id))
    assertEquals("never twice", 30, SupportLogic.adding(shown.copy(id = "t7"), thirty).size)
  }

  @Test
  fun theSentenceForEachRefusal() {
    assertEquals(SupportLogic.Refusal(true, "Cuéntanos un poco más: por lo menos 5 letras."), SupportLogic.failure(ApiError("message_missing", 400), es))
    assertEquals("Tell us a little more: at least 5 characters.", SupportLogic.failure(ApiError("message_missing", 400), en)?.text)
    assertEquals(SupportLogic.Refusal(true, "Tu mensaje es muy largo. Acórtalo a 2,000 caracteres."), SupportLogic.failure(ApiError("message_long", 400), es))
    val many = SupportLogic.failure(ApiError("too_many", 429), es)
    assertEquals("ten a day: not the sign-in's fifteen minutes", "Ya nos escribiste 10 veces hoy. Mañana puedes mandar más; los que ya llegaron los vamos a responder.", many?.text)
    assertFalse("it is about sending at all, not about his words", many?.underBox == true)
    assertTrue(es.message("too_many").contains("15 minutos"))

    val notYet = SupportLogic.Refusal(false, "El soporte todavía no está conectado aquí. Intenta más tarde.")
    assertEquals("a server without the route", notYet, SupportLogic.failure(ApiError("failed", 404), es))
    assertEquals("or not switched on", notYet, SupportLogic.failure(ApiError("setup", 501), es))
    assertEquals("Support isn't connected here yet. Try again later.", SupportLogic.failure(ApiError("failed", 404), en)?.text)
    assertNull("no connection: the app's general sentence is right", SupportLogic.failure(ApiError.offline(), es))
    assertNull(SupportLogic.failure(ApiError("boom", 500), es))
    assertNull("not one of the server's errors", SupportLogic.failure(IllegalStateException("x"), es))

    assertEquals("Recibido. Te respondemos aquí mismo.", SupportLogic.received(es))
    assertEquals("Got it. We'll answer you right here.", SupportLogic.received(en))
    assertTrue("the trial's end points to support", es.message("trial_over").contains("Más → Soporte"))
    assertTrue(en.message("trial_over").contains("More → Support"))
  }

  // MARK: The screen's model

  @Test
  fun sendingAMessage() = runTest {
    val server = SupportServer()
    val m = model(server)
    assertEquals("the list waits on the server", LoadPhase.Loading, m.phase)
    assertEquals(LoroMood.Attentive, m.mood)
    m.load()
    assertEquals(LoadPhase.Ready, m.phase)
    assertEquals(listOf("S-0012", "S-0009"), m.tickets.map { it.number })
    assertFalse("nothing written: Enviar has nothing to send", m.canSend)

    m.type("hola")
    assertTrue("live as soon as something is written", m.canSend)
    assertFalse("too short never leaves the phone", m.send())
    assertTrue(server.sent.isEmpty())
    assertEquals("said under the box", "Cuéntanos un poco más: por lo menos 5 letras.", m.boxError)
    assertNull(m.notice)
    assertEquals(LoroMood.Sorry, m.mood)
    m.type("hola, ")
    assertNull("typing takes the complaint down", m.boxError)

    m.topic = SupportLogic.Topic.IDEA
    m.type("  Estaría bueno ver las fotos del trabajo en el PDF.  ")
    assertEquals("what would go right now", "idea", m.body.topic)
    assertTrue(m.send())
    assertEquals(1, server.sent.size)
    val body = server.sent[0]
    assertEquals("Estaría bueno ver las fotos del trabajo en el PDF.", body.message)
    assertEquals("idea", body.topic)
    assertEquals("Más → Soporte", body.screen)
    assertEquals("2.0 (2017)", body.appVersion)
    assertEquals("Google Pixel 7 · Android 15", body.device)

    assertEquals(SupportModel.Notice(true, "Recibido. Te respondemos aquí mismo."), m.notice)
    assertEquals(LoroMood.Celebrating, m.mood)
    assertEquals("the box empties", "", m.text)
    assertEquals("it joins his list at once, on top", listOf("S-0013", "S-0012", "S-0009"), m.tickets.map { it.number })
    assertEquals(listOf("open", "idea", "2026-12-24T18:00:00Z"), listOf(m.tickets[0].status, m.tickets[0].topic, m.tickets[0].createdAt))

    m.refresh()
    assertEquals("the server's list doesn't double it", listOf("S-0013", "S-0012", "S-0009"), m.tickets.map { it.number })
    assertFalse(m.sending)
    assertFalse(m.refreshing)
    m.type("Otra cosa")
    assertNull("writing again takes \"Recibido\" down", m.notice)
  }

  @Test
  fun whenSendingFails() = runTest {
    val server = SupportServer()
    val heard = ArrayList<Throwable>()
    val m = model(server, heard, preloaded = Sample.tickets)
    assertEquals("a known list draws at once", LoadPhase.Ready, m.phase)

    server.sendFails = ApiError("too_many", 429)
    m.type("Otra vez no me deja enviar.")
    assertFalse(m.send())
    assertEquals(SupportModel.Notice(false, "Ya nos escribiste 10 veces hoy. Mañana puedes mandar más; los que ya llegaron los vamos a responder."), m.notice)
    assertNull("it isn't about his words", m.boxError)
    assertEquals("his words stay to send later", "Otra vez no me deja enviar.", m.text)
    assertEquals("nothing joins the list", 2, m.tickets.size)

    server.sendFails = ApiError("message_long", 400)
    assertFalse(m.send())
    assertEquals("the server's own complaint about the words goes under the box", "Tu mensaje es muy largo. Acórtalo a 2,000 caracteres.", m.boxError)
    assertNull(m.notice)

    server.sendFails = ApiError.offline()
    assertFalse(m.send())
    assertEquals(SupportModel.Notice(false, es.message("offline")), m.notice)
    assertNull(m.boxError)

    server.sendFails = ApiError("signed_out", 401)
    assertFalse(m.send())
    assertTrue("the app hears about every failure, so an ended session signs it out", heard.any { (it as? ApiError)?.signedOut == true })

    m.type("a".repeat(2001))
    assertTrue(m.overLimit)
    assertEquals("2,001 de 2,000", m.counter)
    server.sendFails = null
    assertFalse("too long never leaves the phone either", m.send())
    assertEquals("Tu mensaje es muy largo. Acórtalo a 2,000 caracteres.", m.boxError)
    assertTrue(server.sent.isEmpty())
  }

  @Test
  fun aServerThatDoesNotHaveSupportYet() = runTest {
    // What the live server answers until the routes are deployed: a page that isn't JSON, 404.
    val notYet = "El soporte todavía no está conectado aquí. Intenta más tarde."
    val server = SupportServer()
    server.listFails = ApiError("failed", 404)
    server.sendFails = ApiError("failed", 404)
    val m = model(server)
    m.load()
    assertEquals("said where the list would be", LoadPhase.Failed(notYet), m.phase)
    assertFalse("the box still takes his words", m.canSend)

    m.type("No puedo mandar la factura.")
    assertTrue(m.canSend)
    assertFalse(m.send())
    assertEquals(SupportModel.Notice(false, notYet), m.notice)
    assertEquals("his words are still there", "No puedo mandar la factura.", m.text)
    assertEquals("and the list still says why it is empty", LoadPhase.Failed(notYet), m.phase)

    // A service that never heard of support (the interface's own default) says the same.
    val plain = object : LoroService by SampleService() {
      override suspend fun supportTickets(): List<SupportTicket> = throw ApiError("setup", 501)
      override suspend fun sendSupport(ticket: NewTicket): SupportSent = throw ApiError("setup", 501)
    }
    val p = model(plain)
    p.load()
    assertEquals(LoadPhase.Failed(notYet), p.phase)

    // A list that fails for another reason gets the general sentence, and a later try recovers.
    server.listFails = ApiError.offline()
    val o = model(server)
    o.load()
    assertEquals(LoadPhase.Failed(es.message("offline")), o.phase)
    server.listFails = null
    o.refresh()
    assertEquals("refresh on a failed list is a retry", LoadPhase.Ready, o.phase)
    assertEquals(2, o.tickets.size)

    // A refresh that fails keeps what is on screen.
    server.listFails = ApiError.offline()
    o.refresh()
    assertEquals(LoadPhase.Ready, o.phase)
    assertEquals(2, o.tickets.size)

    // Sending works even when the list never loaded: the ticket is the list.
    val late = SupportServer()
    late.listFails = ApiError.offline()
    val l = model(late)
    l.load()
    l.type("¿Cómo cambio mi logo?")
    assertTrue(l.send())
    assertEquals(LoadPhase.Ready, l.phase)
    assertEquals(listOf("S-0013"), l.tickets.map { it.number })
  }

  @Test
  fun thePictureStandIn() = runTest {
    // The sample stand-in (pictures) takes a message the same way.
    val sample = SampleService()
    val s = model(sample, preloaded = Sample.tickets)
    s.type("Una pregunta más.")
    assertTrue(s.send())
    assertEquals("Una pregunta más.", sample.sentTickets.first().message)
    assertEquals(3, s.tickets.size)
    val opens = SupportModel(service = sample, lang = Lang.EN, explain = { "x" }, failed = "No list", text = "Hi there", boxError = "Too short")
    assertEquals("a picture can open on any state", listOf(LoadPhase.Failed("No list"), "Hi there", "Too short"), listOf(opens.phase, opens.text, opens.boxError))
  }
}
