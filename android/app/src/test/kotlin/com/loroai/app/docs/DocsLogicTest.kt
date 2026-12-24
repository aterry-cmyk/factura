package com.loroai.app.docs

import com.loroai.app.data.*
import com.loroai.app.kit.PillTone
import com.loroai.app.kit.WebAddress
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The documents screens' rules (DocsLogic.kt), check for check the iPhone app's
// native/Sources/LoroChecks/DocsChecks.swift.

class DocsLogicTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)
  private val inv = DocKind.INVOICE
  private val est = DocKind.ESTIMATE

  @Test
  fun whatAStatusIsCalled() {
    // Invoices are "ella", estimates are "él".
    assertEquals("Enviada", DocsLogic.statusLabel(inv, DocStatus.SENT, es))
    assertEquals("Enviado", DocsLogic.statusLabel(est, DocStatus.SENT, es))
    assertEquals("Pagada", DocsLogic.statusLabel(inv, DocStatus.PAID, es))
    assertEquals("Aceptado", DocsLogic.statusLabel(est, DocStatus.ACCEPTED, es))
    assertEquals("Anulada", DocsLogic.statusLabel(inv, DocStatus.VOID, es))
    assertEquals("Anulado", DocsLogic.statusLabel(est, DocStatus.VOID, es))
    assertEquals("Borrador", DocsLogic.statusLabel(inv, DocStatus.DRAFT, es))
    assertEquals("Vencida", DocsLogic.statusLabel(inv, DocStatus.SENT, es, overdue = true))
    assertEquals("a paid invoice is never overdue", "Pagada", DocsLogic.statusLabel(inv, DocStatus.PAID, es, overdue = true))
    assertEquals("an estimate is never overdue", "Enviado", DocsLogic.statusLabel(est, DocStatus.SENT, es, overdue = true))
    assertEquals("Overdue", DocsLogic.statusLabel(inv, DocStatus.SENT, en, overdue = true))
    assertEquals("Accepted", DocsLogic.statusLabel(est, DocStatus.ACCEPTED, en))
  }

  @Test
  fun thePillsColour() {
    assertEquals(PillTone.Bad, DocsLogic.statusTone(inv, DocStatus.SENT, overdue = true))
    assertEquals(PillTone.Wait, DocsLogic.statusTone(inv, DocStatus.SENT))
    assertEquals(PillTone.Good, DocsLogic.statusTone(inv, DocStatus.PAID))
    assertEquals(PillTone.Good, DocsLogic.statusTone(est, DocStatus.ACCEPTED))
    assertEquals(PillTone.Neutral, DocsLogic.statusTone(inv, DocStatus.DRAFT))
    assertEquals(PillTone.Neutral, DocsLogic.statusTone(inv, DocStatus.VOID))
    assertEquals("paid stays good past its date", PillTone.Good, DocsLogic.statusTone(inv, DocStatus.PAID, overdue = true))
  }

  @Test
  fun overdueIsASentInvoicePastItsDayInUtc() {
    assertTrue("a day late", DocsLogic.isOverdue(inv, DocStatus.SENT, "2026-12-13", "2026-12-14"))
    assertFalse("due today isn't late", DocsLogic.isOverdue(inv, DocStatus.SENT, "2026-12-13", "2026-12-13"))
    assertFalse("drafts aren't late", DocsLogic.isOverdue(inv, DocStatus.DRAFT, "2026-12-13", "2026-12-20"))
    assertFalse("estimates aren't late", DocsLogic.isOverdue(est, DocStatus.SENT, "2026-12-13", "2026-12-20"))
    assertEquals("today, in UTC", "2026-12-23", DocsLogic.todayIso(Instant.ofEpochSecond(1_798_000_000)))
  }

  @Test
  fun theFilterChipsForEachSide() {
    assertEquals(listOf("all", "draft", "sent", "overdue", "paid", "void"), DocsLogic.filters(inv, es).map { it.key })
    assertEquals(listOf("Todas", "Borradores", "Enviadas", "Vencidas", "Pagadas", "Anuladas"), DocsLogic.filters(inv, es).map { it.label })
    assertEquals(listOf("all", "draft", "sent", "accepted", "void"), DocsLogic.filters(est, es).map { it.key })
    assertEquals(listOf("Todos", "Borradores", "Enviados", "Aceptados", "Anulados"), DocsLogic.filters(est, es).map { it.label })
    assertEquals("estimates have no overdue filter", "all", DocsLogic.filter("overdue", est))
    assertEquals("invoices have no accepted filter", "all", DocsLogic.filter("accepted", inv))
    assertEquals("void exists on both sides", "void", DocsLogic.filter("void", est))
    assertEquals("an unknown filter is all", "all", DocsLogic.filter("nonsense", inv))
  }

  @Test
  fun theServersTableOfAllowedMoves() {
    assertEquals(listOf(DocStatus.SENT, DocStatus.PAID, DocStatus.VOID), DocsLogic.allowedMoves(inv, DocStatus.DRAFT))
    assertEquals(listOf(DocStatus.SENT, DocStatus.ACCEPTED, DocStatus.VOID), DocsLogic.allowedMoves(est, DocStatus.DRAFT))
    assertEquals(listOf(DocStatus.PAID, DocStatus.VOID), DocsLogic.allowedMoves(inv, DocStatus.SENT))
    assertEquals(listOf(DocStatus.ACCEPTED, DocStatus.VOID), DocsLogic.allowedMoves(est, DocStatus.SENT))
    assertEquals("paid can only be undone", listOf(DocStatus.SENT), DocsLogic.allowedMoves(inv, DocStatus.PAID))
    assertEquals(listOf(DocStatus.SENT, DocStatus.VOID), DocsLogic.allowedMoves(est, DocStatus.ACCEPTED))
    assertTrue("void is final", DocsLogic.allowedMoves(inv, DocStatus.VOID).isEmpty() && DocsLogic.allowedMoves(est, DocStatus.VOID).isEmpty())
    assertFalse("a paid invoice can't be voided", DocsLogic.canMove(inv, DocStatus.PAID, DocStatus.VOID))
    assertFalse("an estimate can't be paid", DocsLogic.canMove(est, DocStatus.SENT, DocStatus.PAID))
  }

  @Test
  fun everyButtonAsksOnlyForAMoveTheServerAllows() {
    for (kind in DocKind.entries) {
      for (status in DocStatus.entries) {
        val plan = DocsLogic.actions(kind, status)
        val where = "$kind $status"
        for (action in plan.all) {
          val next = action.status
          if (next != null) assertTrue("$where: $action must be an allowed move", DocsLogic.canMove(kind, status, next))
          if (action == DocsLogic.Action.CONVERT) {
            assertTrue("$where: only a live estimate converts", kind == DocKind.ESTIMATE && status != DocStatus.VOID)
          }
          if (action == DocsLogic.Action.VIEW_AS_CLIENT || action == DocsLogic.Action.SHARE_LINK) {
            assertTrue("$where: a draft has no client page", status != DocStatus.DRAFT)
          }
          if (action == DocsLogic.Action.SEND || action == DocsLogic.Action.RESEND) {
            assertTrue("$where: closed documents aren't sent", status != DocStatus.PAID && status != DocStatus.VOID)
          }
        }
        assertEquals("$where: no action twice", plan.all.size, plan.all.toSet().size)
        assertTrue("$where: the PDF is always there", plan.all.contains(DocsLogic.Action.PDF))
      }
    }
    assertEquals("draft → Enviar", DocsLogic.Action.SEND, DocsLogic.actions(inv, DocStatus.DRAFT).primary)
    assertEquals("draft estimate → Enviar", DocsLogic.Action.SEND, DocsLogic.actions(est, DocStatus.DRAFT).primary)
    assertEquals("sent invoice → Marcar pagada", DocsLogic.Action.MARK_PAID, DocsLogic.actions(inv, DocStatus.SENT).primary)
    assertEquals("sent estimate → Marcar aceptado", DocsLogic.Action.MARK_ACCEPTED, DocsLogic.actions(est, DocStatus.SENT).primary)
    assertEquals("sent estimate also offers Convertir en factura", DocsLogic.Action.CONVERT, DocsLogic.actions(est, DocStatus.SENT).strong)
    assertEquals("accepted estimate → Convertir en factura", DocsLogic.Action.CONVERT, DocsLogic.actions(est, DocStatus.ACCEPTED).primary)
    assertNull("paid has no main button", DocsLogic.actions(inv, DocStatus.PAID).primary)
    assertTrue("paid → Marcar no pagada, quietly", DocsLogic.actions(inv, DocStatus.PAID).quiet.contains(DocsLogic.Action.MARK_UNPAID))
    assertNull("paid has no Anular", DocsLogic.actions(inv, DocStatus.PAID).danger)
    assertEquals("sent can be voided", DocsLogic.Action.VOID, DocsLogic.actions(inv, DocStatus.SENT).danger)
    assertEquals("void: only the PDF", listOf(DocsLogic.Action.PDF), DocsLogic.actions(inv, DocStatus.VOID).all)
    assertTrue("a draft's link can be copied (that sends it)", DocsLogic.actions(inv, DocStatus.DRAFT).quiet.contains(DocsLogic.Action.COPY_LINK))
    assertEquals("unpaid means sent again", DocStatus.SENT, DocsLogic.Action.MARK_UNPAID.status)
    assertEquals("Marcar pagada", DocsLogic.title(DocsLogic.Action.MARK_PAID, inv, es))
    assertEquals("Convertir en factura", DocsLogic.title(DocsLogic.Action.CONVERT, est, es))
    assertEquals("la factura", "Ver como la ve tu cliente", DocsLogic.title(DocsLogic.Action.VIEW_AS_CLIENT, inv, es))
    assertEquals("el estimado", "Ver como lo ve tu cliente", DocsLogic.title(DocsLogic.Action.VIEW_AS_CLIENT, est, es))
  }

  @Test
  fun theWaysToSendAndWhyNot() {
    val maria = Customer(name = "María Fernanda Rodríguez", email = "maria@example.com", phone = "+13015550100")
    val all = DocsLogic.sendOptions(maria, emailReady = true, smsReady = true, whatsappLoro = true, whatsappShare = "https://wa.me/13015550100", w = es)
    assertEquals(
      "four ways when Loro's WhatsApp is ready",
      listOf(DocsLogic.SendWay.EMAIL, DocsLogic.SendWay.SMS, DocsLogic.SendWay.WHATSAPP_LORO, DocsLogic.SendWay.WHATSAPP_MINE),
      all.map { it.way },
    )
    assertTrue("all open", all.all { it.enabled })
    assertEquals("maria@example.com", all[0].detail)
    assertEquals("(301) 555-0100", all[1].detail)

    val bare = DocsLogic.sendOptions(Customer(name = "Juan"), emailReady = true, smsReady = true, whatsappLoro = false, whatsappShare = "", w = es)
    assertEquals(
      "no Loro WhatsApp unless the server says so",
      listOf(DocsLogic.SendWay.EMAIL, DocsLogic.SendWay.SMS, DocsLogic.SendWay.WHATSAPP_MINE),
      bare.map { it.way },
    )
    assertEquals("Este cliente no tiene correo.", bare[0].blocked)
    assertEquals("Este cliente no tiene celular.", bare[1].blocked)
    assertEquals("Este cliente no tiene celular.", bare[2].blocked)

    val off = DocsLogic.sendOptions(maria, emailReady = false, smsReady = false, whatsappLoro = false, whatsappShare = "https://wa.me/1", w = es)
    assertEquals("El correo todavía no está conectado.", off[0].blocked)
    assertTrue("not connected at the server", off[1].blocked != null && off[2].enabled)

    assertEquals("whatsapp", DocsLogic.SendWay.WHATSAPP_LORO.channel)
    assertNull(DocsLogic.SendWay.WHATSAPP_MINE.channel)
    assertEquals("sms", DocsLogic.SendWay.SMS.channel)
    assertEquals("No se pudo enviar. El detalle quedó en el historial.", DocsLogic.sendFailure("failed", DocsLogic.SendWay.EMAIL, "María", es))
    assertEquals("Este cliente no tiene celular.", DocsLogic.sendFailure("no_recipient", DocsLogic.SendWay.SMS, "María", es))
    assertNull("other errors use the general words", DocsLogic.sendFailure("offline", DocsLogic.SendWay.EMAIL, "María", es))
  }

  @Test
  fun theSeenLine() {
    val now = Instant.parse("2026-12-21T12:30:00Z")
    assertEquals(
      "María la abrió 2 veces · última vez hace 3 h",
      DocsLogic.seenLine("María Fernanda Rodríguez", inv, DocStatus.SENT, 2, "2026-12-21T09:30:00Z", es, now),
    )
    assertEquals("María la abrió 1 vez", DocsLogic.seenLine("María", inv, DocStatus.SENT, 1, null, es, now))
    assertEquals("María todavía no la ha abierto. Te aviso cuando la abra.", DocsLogic.seenLine("María", inv, DocStatus.SENT, 0, null, es, now))
    assertEquals("an estimate is 'lo'", "Ana todavía no lo ha abierto. Te aviso cuando lo abra.", DocsLogic.seenLine("Ana López", est, DocStatus.SENT, 0, null, es, now))
    assertEquals("no name", "El cliente todavía no la ha abierto. Te aviso cuando la abra.", DocsLogic.seenLine("", inv, DocStatus.PAID, 0, null, es, now))
    assertNull("drafts have no seen line", DocsLogic.seenLine("María", inv, DocStatus.DRAFT, 0, null, es, now))
    assertNull("void has no seen line", DocsLogic.seenLine("María", inv, DocStatus.VOID, 3, null, es, now))
    assertEquals("María opened it once", DocsLogic.seenLine("María", inv, DocStatus.SENT, 1, null, en, now))
  }

  @Test
  fun whereADocumentStands() {
    assertEquals(
      "Vence el 4 de enero de 2027",
      DocsLogic.standing(inv, DocStatus.SENT, "2027-01-04", null, null, null, 0, "2026-12-21", es),
    )
    assertEquals(
      "late, with a fee",
      "Venció el 13 de diciembre de 2026 · incluye \$25.00 de recargo",
      DocsLogic.standing(inv, DocStatus.SENT, "2026-12-13", null, null, null, 2_500, "2026-12-21", es),
    )
    assertEquals(
      "Pagada el 19 de diciembre de 2026",
      DocsLogic.standing(inv, DocStatus.PAID, "2026-12-13", "2026-12-19T18:20:00Z", "manual", null, 0, "2026-12-21", es),
    )
    assertEquals(
      "paid online, no date",
      "Pagada en línea",
      DocsLogic.standing(inv, DocStatus.PAID, "2026-12-13", null, "online", null, 0, "2026-12-21", es),
    )
    assertEquals(
      "an estimate is valid until",
      "Válido hasta el 2 de enero de 2027",
      DocsLogic.standing(est, DocStatus.SENT, "2027-01-02", null, null, null, 0, "2027-02-01", es),
    )
    assertEquals(
      "Aceptado el 5 de diciembre de 2026",
      DocsLogic.standing(est, DocStatus.ACCEPTED, "2027-01-02", null, null, "2026-12-05T10:00:00Z", 0, "2026-12-21", es),
    )
    assertEquals("an open invoice shows what is owed today", 235_700, DocsLogic.headlineCents(inv, DocStatus.SENT, 233_200, 235_700))
    assertEquals("a paid one shows its total", 233_200, DocsLogic.headlineCents(inv, DocStatus.PAID, 233_200, 0))
    assertEquals("an estimate shows its total", 850_000, DocsLogic.headlineCents(est, DocStatus.SENT, 850_000, 0))
  }

  @Test
  fun theDocumentsOwnWords() {
    assertEquals("no late fee, no sentence", "", DocsLogic.lateFeeTerms(LateFee.None, inv, Lang.ES))
    assertEquals(
      "Recargo de \$25.00 si se paga más de 5 días después del vencimiento.",
      DocsLogic.lateFeeTerms(LateFee.Flat(2_500, 5), inv, Lang.ES),
    )
    assertEquals("Recargo de \$25.00 si se paga después del vencimiento.", DocsLogic.lateFeeTerms(LateFee.Flat(2_500, 0), inv, Lang.ES))
    assertEquals("Recargo de 1.5% al mes si se paga después del vencimiento.", DocsLogic.lateFeeTerms(LateFee.Percent(1.5, 0), inv, Lang.ES))
    assertEquals(
      "A late fee of 2% per month applies if paid more than 10 days after the due date.",
      DocsLogic.lateFeeTerms(LateFee.Percent(2.0, 10), inv, Lang.EN),
    )
    assertEquals("estimates have no late fee", "", DocsLogic.lateFeeTerms(LateFee.Flat(2_500, 5), est, Lang.ES))

    val pay = PaymentMethods(
      check = PaymentMethods.Check(true, "Pintura Hernández LLC"),
      zelle = PaymentMethods.Handle(true, "3015550199"),
      venmo = PaymentMethods.Handle(false, "@jose"),
      cash = PaymentMethods.Cash(true),
    )
    assertEquals(
      "ways to pay, in the web's order, only those on",
      listOf("Zelle: 3015550199", "Cheque — a nombre de: Pintura Hernández LLC", "Efectivo"),
      DocsLogic.paymentLines(pay, Lang.ES),
    )
    assertTrue("no ways to pay", DocsLogic.paymentLines(PaymentMethods(), Lang.ES).isEmpty())
    assertEquals(
      "business lines skip what's empty",
      listOf("1200 Main St", "(301) 555-0199"),
      DocsLogic.businessLines(Business(name = "X", address = "1200 Main St", phone = "+13015550199")),
    )
    assertEquals("4 × \$100.00", DocsLogic.quantityLine(4.0, 10_000, Lang.ES))
    assertEquals("half quantities", "1.5 × \$90.00", DocsLogic.quantityLine(1.5, 9_000, Lang.ES))
    assertEquals("Impuesto (6% MD)", DocsLogic.taxLabel(6.0, "MD", Lang.ES))
    assertEquals("Tax (6.25%)", DocsLogic.taxLabel(6.25, "", Lang.EN))
    assertEquals("2", DocsLogic.number(2.0))
    assertEquals("1.5", DocsLogic.number(1.5))
    assertEquals("6.25", DocsLogic.number(6.25))
    assertEquals("400", DocsLogic.number(400.0))
  }

  @Test
  fun people() {
    assertEquals("two initials", "MF", DocsLogic.initials("María Fernanda Rodríguez"))
    assertEquals("one name", "J", DocsLogic.initials("juan"))
    assertEquals("no name", "?", DocsLogic.initials("  "))
    assertEquals("no name", "?", DocsLogic.initials(""))
    assertEquals("a business", "PH", DocsLogic.initials("Pintura Hernández LLC"))
    assertEquals("María", DocsLogic.firstName("María Fernanda Rodríguez"))
    assertEquals("", DocsLogic.firstName(""))
    assertEquals("1 proyecto · 2 facturas y estimados", DocsLogic.clientCounts(1, 2, es))
    assertEquals("one document", "1 factura o estimado", DocsLogic.clientCounts(0, 1, es))
    assertEquals("projects only", "2 projects", DocsLogic.clientCounts(2, 0, en))
    assertEquals("nothing yet", "", DocsLogic.clientCounts(0, 0, es))
    assertEquals("no search shows everyone", Sample.clients.size, DocsLogic.search(Sample.clients, "").size)
    assertEquals("accents and case don't matter", listOf("c3"), DocsLogic.search(Sample.clients, "maria").map { it.id })
    assertEquals("company counts", listOf("c3"), DocsLogic.search(Sample.clients, "esquina").map { it.id })
    assertEquals("phone digits count", listOf("c2"), DocsLogic.search(Sample.clients, "555-0111").map { it.id })
    assertTrue("no match", DocsLogic.search(Sample.clients, "zapata").isEmpty())
  }

  @Test
  fun more() {
    assertEquals("Dueño", DocsLogic.roleName(true, es))
    assertEquals("Equipo", DocsLogic.roleName(false, es))
    assertEquals("Te quedan 11 días de prueba", DocsLogic.trialLine(11, es))
    assertEquals("Te queda 1 día de prueba", DocsLogic.trialLine(1, es))
    assertNull("no trial", DocsLogic.trialLine(null, es))
    assertEquals("zero only comes once it is over", "Tu prueba terminó", DocsLogic.trialLine(0, es))
    assertEquals("7 de 20 facturas este mes", DocsLogic.usageLine(7, 20, es))
    assertNull("usage only with a limit", DocsLogic.usageLine(7, null, es))
    assertEquals(0.35, DocsLogic.usageFraction(7, 20), 1e-9)
    assertEquals(1.0, DocsLogic.usageFraction(30, 20), 0.0)
    assertEquals(0.0, DocsLogic.usageFraction(3, null), 0.0)
  }

  @Test
  fun chat() {
    val answer = "Te deben \$3,550 en 2 facturas.\nLa de Juan venció."
    assertEquals("words", 10, DocsLogic.wordCount(answer))
    assertEquals("nothing yet", "", DocsLogic.words(answer, 0))
    assertEquals("three words", "Te deben \$3,550", DocsLogic.words(answer, 3))
    assertEquals("line breaks are kept", "Te deben \$3,550 en 2 facturas.\nLa", DocsLogic.words(answer, 7))
    assertEquals("all of it", answer, DocsLogic.words(answer, 10))
    assertEquals("all of it", answer, DocsLogic.words(answer, 99))
    assertEquals("a question is trimmed", "¿Cuánto me deben?", DocsLogic.question("  ¿Cuánto me deben?\n"))
    assertNull("blank isn't one", DocsLogic.question(" \n "))
    assertEquals("at most 2,000 characters", 2_000, DocsLogic.question("a".repeat(2_500))?.length)
    assertEquals("Loro no pudo responder. Intenta de nuevo.", DocsLogic.chatError(ApiError("loro_failed", 502), es))
    assertEquals("Escribe tu pregunta primero.", DocsLogic.chatError(ApiError("bad_messages", 400), es))
    assertTrue("plan limit", DocsLogic.chatError(ApiError("limit_ai", 402), es).startsWith("Llegaste al límite"))
    assertTrue("offline", DocsLogic.chatError(ApiError.offline(), es).startsWith("No hay conexión"))
    assertEquals("anything that isn't the server's own error", "Loro no pudo responder. Intenta de nuevo.", DocsLogic.chatError(IllegalStateException("x"), es))
  }

  @Test
  fun webPathsKeepTheirQueryAndSection() {
    // On the iPhone this is DocsLogic.webTarget; here the kit's WebAddress puts the path on the site as it is.
    val base = "https://factura-eight.vercel.app"
    assertEquals("plain path", "https://factura-eight.vercel.app/clients/abc", WebAddress.of("/clients/abc", base))
    assertEquals("a section", "https://factura-eight.vercel.app/settings#pagos", WebAddress.of("/settings#pagos", base))
    assertEquals("a query", "https://factura-eight.vercel.app/projects/new?from=abc", WebAddress.of("/projects/new?from=abc", base))
    assertEquals("support in English", "https://factura-eight.vercel.app/support?lang=en", WebAddress.of("/support?lang=en", base))
    assertEquals("both", "https://factura-eight.vercel.app/a?x=1#y", WebAddress.of("/a?x=1#y", base))
  }

  @Test
  fun whatMasListsAndWhereItsRowsGo() {
    val groups = MoreRows.groups(Sample.me, es)
    assertEquals("an owner sees every group", listOf("work", "money", "account", "help"), groups.map { it.id })
    val rows = groups.flatMap { it.rows }
    assertEquals("his prices are a screen of the app", MorePaths.pricesPath, rows.first { it.key == MoreRows.Key.PRICES }.path)
    assertEquals("material prices are the web page", "/prices", rows.first { it.key == MoreRows.Key.MATERIALS }.path)
    assertNull("clients open the app's own list", rows.first { it.key == MoreRows.Key.CLIENTS }.path)
    assertEquals(Sample.me.counts.clients, rows.first { it.key == MoreRows.Key.CLIENTS }.count)
    assertTrue("not an admin: no Admin row", rows.none { it.key == MoreRows.Key.ADMIN })
    assertTrue("the opening story isn't on Android yet", rows.none { it.path == MorePaths.storyPath })
    val help = groups.first { it.id == "help" }.rows
    assertEquals(
      "support, the questions page, the terms, privacy",
      listOf(MoreRows.Key.SUPPORT, MoreRows.Key.HELP, MoreRows.Key.TERMS, MoreRows.Key.PRIVACY), help.map { it.key },
    )
    assertEquals("support is a screen of the app", MorePaths.supportPath, help.first().path)
    assertEquals(listOf("Soporte", "Preguntas frecuentes", "Términos de servicio", "Política de privacidad"), help.map { it.title })
    assertEquals("/terms", help[2].path)
    assertEquals("/privacy", help[3].path)
    assertEquals("/terms?lang=en", MoreRows.groups(Sample.me, en).flatMap { it.rows }.first { it.key == MoreRows.Key.TERMS }.path)
    assertEquals("/support", rows.first { it.key == MoreRows.Key.HELP }.path)
    assertEquals("/support?lang=en", MoreRows.groups(Sample.me, en).flatMap { it.rows }.first { it.key == MoreRows.Key.HELP }.path)

    val member = Sample.me.copy(user = Sample.me.user.copy(role = "member", isAdmin = true))
    val memberGroups = MoreRows.groups(member, es)
    assertEquals("a team member has no team or payments to manage", listOf("work", "account", "help"), memberGroups.map { it.id })
    val account = memberGroups.first { it.id == "account" }.rows.map { it.key }
    assertEquals("WhatsApp joins Tu cuenta", MoreRows.Key.WHATSAPP, account.first())
    assertEquals("an admin sees Admin", MoreRows.Key.ADMIN, account.last())

    assertEquals("Cobros en línea", WebTitles.title("/settings#pagos", es))
    assertEquals("Ajustes del negocio", WebTitles.title("/settings", es))
    assertEquals("Cliente", WebTitles.title("/clients/abc", es))
    assertEquals("New project", WebTitles.title("/projects/new?from=abc", en))
    assertEquals("Proyecto", WebTitles.title("/projects/abc", es))
    assertEquals("Términos de servicio", WebTitles.title("/terms", es))
    assertEquals("Terms of service", WebTitles.title("/terms?lang=en", en))
    assertEquals("Política de privacidad", WebTitles.title("/privacy", es))
    assertEquals("Preguntas frecuentes", WebTitles.title("/support", es))
    assertEquals("Loro", WebTitles.title("/somewhere", es))
  }
}
