package com.loroai.app.docs

import com.loroai.app.data.*
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Más → Soporte: the rules, the wire format of the contract (POST and GET /api/support), and the
// screen's model against a stand-in server, including a server that doesn't have support yet.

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

  private fun model(server: LoroService, heard: MutableList<Throwable> = ArrayList(), preloaded: List<SupportTicket>? = null) = SupportModel(
    service = server, lang = Lang.ES,
    explain = { e -> heard.add(e); es.error(e) },
    appVersion = "2.0 (2017)", device = "Google Pixel 7 · Android 15",
    preloaded = preloaded, now = { "2026-12-24T18:00:00Z" },
  )

  // MARK: The rules

  @Test
  fun whatAMessageNeeds() {
    assertEquals("nothing written", "message_missing", SupportLogic.problem(""))
    assertEquals("four letters aren't enough", "message_missing", SupportLogic.problem("  hola  "))
    assertNull("five are", SupportLogic.problem("ayuda"))
    assertNull("spaces around don't count against it", SupportLogic.problem("  " + "a".repeat(2000) + "\n"))
    assertEquals("message_long", SupportLogic.problem("a".repeat(2001)))
    assertNull("the counter stays away while there is room", SupportLogic.counter("a".repeat(1799)))
    assertEquals("and shows near the end", "1800 / 2000", SupportLogic.counter("a".repeat(1800)))
    assertEquals("2001 / 2000", SupportLogic.counter("a".repeat(2001)))
  }

  @Test
  fun theTopicsAndHowATicketReads() {
    assertEquals(listOf("problem", "question", "idea"), SupportLogic.Topic.entries.map { it.raw })
    assertEquals(listOf("Problema", "Pregunta", "Idea"), SupportLogic.Topic.entries.map { it.label(es) })
    assertEquals(listOf("Problem", "Question", "Idea"), SupportLogic.Topic.entries.map { it.label(en) })
    assertEquals("an unknown topic reads as a problem", SupportLogic.Topic.PROBLEM, SupportLogic.Topic.of("billing"))

    assertEquals(listOf("Abierto", "Respondido", "Cerrado"), listOf("open", "answered", "closed").map { SupportLogic.statusLabel(it, es) })
    assertEquals(listOf("Open", "Answered", "Closed"), listOf("open", "answered", "closed").map { SupportLogic.statusLabel(it, en) })
    assertEquals("a status the app doesn't know is still open", "Abierto", SupportLogic.statusLabel("waiting", es))
    assertTrue(SupportLogic.answered("answered"))
    assertFalse(SupportLogic.answered("open"))
    assertTrue(SupportLogic.closed("closed"))

    assertEquals("S-0012 · Problema", SupportLogic.title(Sample.tickets[0], es))
    assertEquals("S-0009 · Idea", SupportLogic.title(Sample.tickets[1], en))
    assertEquals("no number yet: just the topic", "Pregunta", SupportLogic.title(SupportTicket(topic = "question"), es))
    assertEquals("22 dic", SupportLogic.date("2026-12-22T15:10:00Z", Lang.ES))
    assertEquals("Dec 22", SupportLogic.date("2026-12-22T15:10:00Z", Lang.EN))
    assertEquals("no date, no words", "", SupportLogic.date("", Lang.ES))
  }

  @Test
  fun whatTheAppSaysAboutItself() {
    assertEquals("2.0 (2017)", SupportLogic.appVersion("2.0", 2017))
    assertEquals("(7)", SupportLogic.appVersion(null, 7))
    assertTrue("never over 40 characters", SupportLogic.appVersion("v".repeat(60), 1).length <= 40)

    assertEquals("Google Pixel 7 · Android 15", SupportLogic.device("Google", "Pixel 7", "15"))
    assertEquals("the maker isn't said twice", "samsung SM-S911U · Android 14", SupportLogic.device("samsung", "samsung SM-S911U", "14"))
    assertEquals("a lower-case maker gets its capital", "Motorola moto g power · Android 13", SupportLogic.device("motorola", "moto g power", "13"))
    assertEquals("nothing known about the phone", "Android", SupportLogic.device(null, null, null))
    assertTrue("never over 80 characters", SupportLogic.device("m".repeat(60), "x".repeat(60), "15").length <= 80)

    val body = SupportLogic.ticket("  No me deja enviar la factura.  ", SupportLogic.Topic.QUESTION, "2.0 (2017)", "Google Pixel 7 · Android 15")
    assertEquals("the words go without the spaces around them", "No me deja enviar la factura.", body.message)
    assertEquals("question", body.topic)
    assertEquals("Más → Soporte", body.screen)
    assertEquals("2.0 (2017)", body.appVersion)
    assertEquals("Google Pixel 7 · Android 15", body.device)
  }

  // MARK: The contract's wire format

  @Test
  fun whatGoesToTheServerAndWhatComesBack() {
    val body = SupportLogic.ticket("No me deja enviar.", SupportLogic.Topic.PROBLEM, "2.0 (2017)", "Google Pixel 7 · Android 15")
    assertEquals(
      """{"message":"No me deja enviar.","topic":"problem","screen":"Más → Soporte","appVersion":"2.0 (2017)","device":"Google Pixel 7 · Android 15"}""",
      LoroJson.encodeToString(NewTicket.serializer(), body),
    )
    assertEquals(
      "what the app doesn't know is left out, not sent empty",
      """{"message":"Una idea.","topic":"idea","screen":"Más → Soporte"}""",
      LoroJson.encodeToString(NewTicket.serializer(), SupportLogic.ticket("Una idea.", SupportLogic.Topic.IDEA, "", "")),
    )

    val sent = LoroJson.decodeFromString(SupportSent.serializer(), """{"ok":true,"id":"6f1c","number":"S-0012"}""")
    assertEquals("S-0012", sent.number)
    assertEquals("6f1c", sent.id)

    val tickets = LoroJson.decodeFromString(
      ListSerializer(SupportTicket.serializer()),
      """[{"id":"a","number":"S-0012","topic":"problem","message":"No llegó","status":"answered","reply":"Ya está","createdAt":"2026-12-22T15:10:00Z","answeredAt":"2026-12-22T17:42:00Z","extra":1},
          {"id":"b","number":"S-0009","topic":"idea","message":"Fotos","status":"open","reply":"","createdAt":"2026-12-18T21:03:00Z","answeredAt":null}]""",
    )
    assertEquals(listOf("answered", "open"), tickets.map { it.status })
    assertEquals("Ya está", tickets[0].reply)
    assertNull("not answered yet", tickets[1].answeredAt)
    assertEquals("", tickets[1].reply)
  }

  @Test
  fun theSentenceForEachFailure() {
    assertEquals("Escribe un poco más: por lo menos 5 letras.", SupportLogic.failure(ApiError("message_missing", 400), es))
    assertEquals("Write a little more: at least 5 characters.", SupportLogic.failure(ApiError("message_missing", 400), en))
    assertTrue(SupportLogic.failure(ApiError("message_long", 400), es).contains("2000"))
    assertTrue(SupportLogic.failure(ApiError("message_long", 400), en).contains("2,000"))
    val many = "Ya mandaste varios mensajes hoy. Mañana puedes mandar más."
    assertEquals("ten a day: not the sign-in's fifteen minutes", many, SupportLogic.failure(ApiError("too_many", 429), es))
    assertEquals("a 429 without the code reads the same", many, SupportLogic.failure(ApiError("failed", 429), es))
    assertEquals("You've sent several messages today. You can send more tomorrow.", SupportLogic.failure(ApiError("too_many", 429), en))

    val notYet = "El soporte todavía no está disponible. Intenta más tarde."
    assertEquals("a server without the route", notYet, SupportLogic.failure(ApiError("failed", 404), es))
    assertEquals("or without the method", notYet, SupportLogic.failure(ApiError("failed", 405), es))
    assertEquals("or not switched on", notYet, SupportLogic.failure(ApiError("setup", 501), es))
    assertEquals("Support isn't available yet. Try again later.", SupportLogic.failure(ApiError("failed", 404), en))
    assertTrue(SupportLogic.unavailable(ApiError("failed", 404)))
    assertFalse("no connection is worth another try", SupportLogic.unavailable(ApiError.offline()))
    assertEquals(es.message("offline"), SupportLogic.failure(ApiError.offline(), es))
    assertEquals("anything else is the general sentence, never the raw error", es.generic, SupportLogic.failure(ApiError("boom", 500), es))

    assertEquals("Recibido. Te respondemos aquí mismo.", SupportLogic.received(es))
    assertTrue("the trial's end points to support", es.message("trial_over").contains("Más → Soporte"))
    assertTrue(en.message("trial_over").contains("More → Support"))
  }

  // MARK: The screen's model

  @Test
  fun sendingAMessage() = runTest {
    val server = SupportServer()
    val m = model(server)
    assertEquals("the list waits on the server", LoadPhase.Loading, m.phase)
    m.load()
    assertEquals(LoadPhase.Ready, m.phase)
    assertEquals(listOf("S-0012", "S-0009"), m.tickets.map { it.number })
    assertFalse("nothing written: Enviar has nothing to send", m.canSend)

    m.type("hola")
    assertTrue(m.canSend)
    assertFalse("too short never leaves the phone", m.send())
    assertTrue(server.sent.isEmpty())
    assertEquals(SupportModel.Notice(false, "Escribe un poco más: por lo menos 5 letras."), m.notice)
    m.type("hola, ")
    assertNull("typing takes the complaint down", m.notice)

    m.topic = SupportLogic.Topic.IDEA
    m.type("  Estaría bueno ver las fotos del trabajo en el PDF.  ")
    assertTrue(m.send())
    assertEquals(1, server.sent.size)
    val body = server.sent[0]
    assertEquals("Estaría bueno ver las fotos del trabajo en el PDF.", body.message)
    assertEquals("idea", body.topic)
    assertEquals("Más → Soporte", body.screen)
    assertEquals("2.0 (2017)", body.appVersion)
    assertEquals("Google Pixel 7 · Android 15", body.device)

    assertEquals(SupportModel.Notice(true, "Recibido. Te respondemos aquí mismo."), m.notice)
    assertEquals("the box empties", "", m.message)
    assertEquals("and goes back to the first topic", SupportLogic.Topic.PROBLEM, m.topic)
    assertEquals("it joins his list at once, on top", listOf("S-0013", "S-0012", "S-0009"), m.tickets.map { it.number })
    assertEquals("open", m.tickets[0].status)
    assertEquals("idea", m.tickets[0].topic)
    assertEquals("2026-12-24T18:00:00Z", m.tickets[0].createdAt)

    m.load()
    assertEquals("the server's list doesn't double it", listOf("S-0013", "S-0012", "S-0009"), m.tickets.map { it.number })
    assertFalse(m.sending)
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
    assertEquals(SupportModel.Notice(false, "Ya mandaste varios mensajes hoy. Mañana puedes mandar más."), m.notice)
    assertEquals("his words stay to send later", "Otra vez no me deja enviar.", m.message)
    assertEquals("nothing joins the list", 2, m.tickets.size)

    server.sendFails = ApiError("message_long", 400)
    assertFalse(m.send())
    assertTrue(m.notice?.text?.contains("2000") == true)

    server.sendFails = ApiError.offline()
    assertFalse(m.send())
    assertEquals(es.message("offline"), m.notice?.text)

    server.sendFails = ApiError("signed_out", 401)
    assertFalse(m.send())
    assertTrue("the app hears about every failure, so an ended session signs it out", heard.any { (it as? ApiError)?.signedOut == true })

    m.type("a".repeat(2001))
    assertTrue(m.tooLong)
    assertEquals("2001 / 2000", m.counter)
    server.sendFails = null
    assertFalse("too long never leaves the phone either", m.send())
    assertTrue(server.sent.isEmpty())
  }

  @Test
  fun aServerThatDoesNotHaveSupportYet() = runTest {
    // What the live server answers until the routes are deployed: a page that isn't JSON, 404.
    val server = SupportServer()
    server.listFails = ApiError("failed", 404)
    server.sendFails = ApiError("failed", 404)
    val m = model(server)
    m.load()
    assertEquals(LoadPhase.Failed("El soporte todavía no está disponible. Intenta más tarde."), m.phase)
    assertTrue("there is nothing to try again", m.unavailable)

    m.type("No puedo mandar la factura.")
    assertFalse(m.send())
    assertEquals(SupportModel.Notice(false, "El soporte todavía no está disponible. Intenta más tarde."), m.notice)
    assertEquals("his words are still there", "No puedo mandar la factura.", m.message)

    // The plain stand-in (a service that never heard of support) says the same.
    val plain = object : LoroService by SampleService() {
      override suspend fun supportTickets(): List<SupportTicket> = throw ApiError("setup", 501)
      override suspend fun sendSupport(ticket: NewTicket): SupportSent = throw ApiError("setup", 501)
    }
    val p = model(plain)
    p.load()
    assertTrue(p.unavailable)

    // A list that fails for another reason is worth another try, and a later load recovers.
    server.listFails = ApiError.offline()
    val o = model(server)
    o.load()
    assertEquals(LoadPhase.Failed(es.message("offline")), o.phase)
    assertFalse(o.unavailable)
    server.listFails = null
    o.retry()
    assertEquals(LoadPhase.Ready, o.phase)
    assertEquals(2, o.tickets.size)

    // A refresh that fails keeps what is on screen.
    server.listFails = ApiError.offline()
    o.load()
    assertEquals(LoadPhase.Ready, o.phase)
    assertEquals(2, o.tickets.size)
  }

  @Test
  fun aFirstMessageOnAnEmptyList() = runTest {
    val server = SupportServer()
    server.list = emptyList()
    val m = model(server)
    m.load()
    assertTrue(m.tickets.isEmpty())
    m.type("¿Cómo cambio mi logo?")
    m.topic = SupportLogic.Topic.QUESTION
    assertTrue(m.send())
    assertEquals(listOf("S-0013"), m.tickets.map { it.number })

    // The sample stand-in (pictures) takes a message the same way.
    val sample = SampleService()
    val s = model(sample, preloaded = Sample.tickets)
    s.type("Una pregunta más.")
    assertTrue(s.send())
    assertEquals("Una pregunta más.", sample.sentTickets.first().message)
    assertEquals(3, s.tickets.size)
  }
}
