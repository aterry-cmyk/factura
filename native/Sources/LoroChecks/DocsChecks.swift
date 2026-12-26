import Foundation
import LoroKit
import LoroDocs

// Checks for the documents screens' rules (Sources/LoroDocs/DocsLogic.swift). Called from main.swift.

func docsChecks() {
  let es = Words(.es), en = Words(.en)
  typealias L = DocsLogic

  // What a status is called: invoices are "ella", estimates are "él".
  check(L.statusLabel(kind: .invoice, status: .sent, es) == "Enviada", "sent invoice")
  check(L.statusLabel(kind: .estimate, status: .sent, es) == "Enviado", "sent estimate")
  check(L.statusLabel(kind: .invoice, status: .paid, es) == "Pagada", "paid invoice")
  check(L.statusLabel(kind: .estimate, status: .accepted, es) == "Aceptado", "accepted estimate")
  check(L.statusLabel(kind: .invoice, status: .void, es) == "Anulada", "void invoice")
  check(L.statusLabel(kind: .estimate, status: .void, es) == "Anulado", "void estimate")
  check(L.statusLabel(kind: .invoice, status: .draft, es) == "Borrador", "draft")
  check(L.statusLabel(kind: .invoice, status: .sent, overdue: true, es) == "Vencida", "overdue invoice")
  check(L.statusLabel(kind: .invoice, status: .paid, overdue: true, es) == "Pagada", "a paid invoice is never overdue")
  check(L.statusLabel(kind: .estimate, status: .sent, overdue: true, es) == "Enviado", "an estimate is never overdue")
  check(L.statusLabel(kind: .invoice, status: .sent, overdue: true, en) == "Overdue", "overdue, English")
  check(L.statusLabel(kind: .estimate, status: .accepted, en) == "Accepted", "accepted, English")

  // The pill's colour.
  check(L.statusTone(kind: .invoice, status: .sent, overdue: true) == .bad, "overdue is bad")
  check(L.statusTone(kind: .invoice, status: .sent) == .wait, "sent is waiting")
  check(L.statusTone(kind: .invoice, status: .paid) == .good, "paid is good")
  check(L.statusTone(kind: .estimate, status: .accepted) == .good, "accepted is good")
  check(L.statusTone(kind: .invoice, status: .draft) == .neutral, "draft is neutral")
  check(L.statusTone(kind: .invoice, status: .void) == .neutral, "void is neutral")
  check(L.statusTone(kind: .invoice, status: .paid, overdue: true) == .good, "paid stays good past its date")

  // Overdue: a sent invoice past its day, counted in UTC.
  check(L.isOverdue(kind: .invoice, status: .sent, dueDate: "2026-12-13", today: "2026-12-14"), "a day late")
  check(!L.isOverdue(kind: .invoice, status: .sent, dueDate: "2026-12-13", today: "2026-12-13"), "due today isn't late")
  check(!L.isOverdue(kind: .invoice, status: .draft, dueDate: "2026-12-13", today: "2026-12-20"), "drafts aren't late")
  check(!L.isOverdue(kind: .estimate, status: .sent, dueDate: "2026-12-13", today: "2026-12-20"), "estimates aren't late")
  check(L.todayIso(Date(timeIntervalSince1970: 1_798_000_000)) == "2026-12-23", "today, in UTC")

  // The filter chips for each side.
  check(L.filters(kind: .invoice, es).map(\.key) == ["all", "draft", "sent", "overdue", "paid", "void"], "invoice filters")
  check(L.filters(kind: .invoice, es).map(\.label) == ["Todas", "Borradores", "Enviadas", "Vencidas", "Pagadas", "Anuladas"], "invoice filter names")
  check(L.filters(kind: .estimate, es).map(\.key) == ["all", "draft", "sent", "accepted", "void"], "estimate filters")
  check(L.filters(kind: .estimate, es).map(\.label) == ["Todos", "Borradores", "Enviados", "Aceptados", "Anulados"], "estimate filter names")
  check(L.filter("overdue", validFor: .estimate) == "all", "estimates have no overdue filter")
  check(L.filter("accepted", validFor: .invoice) == "all", "invoices have no accepted filter")
  check(L.filter("void", validFor: .estimate) == "void", "void exists on both sides")
  check(L.filter("nonsense", validFor: .invoice) == "all", "an unknown filter is all")

  // The server's table of allowed moves.
  check(L.allowedMoves(kind: .invoice, from: .draft) == [.sent, .paid, .void], "draft invoice")
  check(L.allowedMoves(kind: .estimate, from: .draft) == [.sent, .accepted, .void], "draft estimate")
  check(L.allowedMoves(kind: .invoice, from: .sent) == [.paid, .void], "sent invoice")
  check(L.allowedMoves(kind: .estimate, from: .sent) == [.accepted, .void], "sent estimate")
  check(L.allowedMoves(kind: .invoice, from: .paid) == [.sent], "paid can only be undone")
  check(L.allowedMoves(kind: .estimate, from: .accepted) == [.sent, .void], "accepted estimate")
  check(L.allowedMoves(kind: .invoice, from: .void).isEmpty && L.allowedMoves(kind: .estimate, from: .void).isEmpty, "void is final")
  check(!L.canMove(kind: .invoice, from: .paid, to: .void), "a paid invoice can't be voided")
  check(!L.canMove(kind: .estimate, from: .sent, to: .paid), "an estimate can't be paid")

  // Every button a document shows asks only for a move the server allows, and there is one main one.
  for kind in DocKind.allCases {
    for status in DocStatus.allCases {
      let plan = L.actions(kind: kind, status: status)
      for action in plan.all {
        if let next = action.status {
          check(L.canMove(kind: kind, from: status, to: next), "\(kind) \(status): \(action) must be an allowed move")
        }
        if action == .convert { check(kind == .estimate && status != .void, "\(kind) \(status): only a live estimate converts") }
        if action == .viewAsClient || action == .shareLink { check(status != .draft, "\(kind) \(status): a draft has no client page") }
        if action == .send || action == .resend { check(status != .paid && status != .void, "\(kind) \(status): closed documents aren't sent") }
      }
      check(Set(plan.all).count == plan.all.count, "\(kind) \(status): no action twice")
      check(plan.all.contains(.pdf), "\(kind) \(status): the PDF is always there")
    }
  }
  check(L.actions(kind: .invoice, status: .draft).primary == .send, "draft → Enviar")
  check(L.actions(kind: .estimate, status: .draft).primary == .send, "draft estimate → Enviar")
  check(L.actions(kind: .invoice, status: .sent).primary == .markPaid, "sent invoice → Marcar pagada")
  check(L.actions(kind: .estimate, status: .sent).primary == .markAccepted, "sent estimate → Marcar aceptado")
  check(L.actions(kind: .estimate, status: .sent).strong == .convert, "sent estimate also offers Convertir en factura")
  check(L.actions(kind: .estimate, status: .accepted).primary == .convert, "accepted estimate → Convertir en factura")
  check(L.actions(kind: .invoice, status: .paid).primary == nil && L.actions(kind: .invoice, status: .paid).quiet.contains(.markUnpaid), "paid → Marcar no pagada, quietly")
  check(L.actions(kind: .invoice, status: .paid).danger == nil, "paid has no Anular")
  check(L.actions(kind: .invoice, status: .sent).danger == .void, "sent can be voided")
  check(L.actions(kind: .invoice, status: .void).all == [.pdf], "void: only the PDF")
  check(L.actions(kind: .invoice, status: .draft).quiet.contains(.copyLink), "a draft's link can be copied (that sends it)")
  check(L.Action.markUnpaid.status == .sent, "unpaid means sent again")
  check(L.title(.markPaid, kind: .invoice, es) == "Marcar pagada" && L.title(.convert, kind: .estimate, es) == "Convertir en factura", "button names")
  check(L.title(.viewAsClient, kind: .invoice, es) == "Ver como la ve tu cliente" && L.title(.viewAsClient, kind: .estimate, es) == "Ver como lo ve tu cliente", "la factura, el estimado")

  // The ways to send, and why not.
  let maria = Customer(name: "María Fernanda Rodríguez", email: "maria@example.com", phone: "+13015550100")
  let all = L.sendOptions(customer: maria, emailReady: true, smsReady: true, whatsappLoro: true, whatsappShare: "https://wa.me/13015550100", es)
  check(all.map(\.way) == [.email, .sms, .whatsappLoro, .whatsappMine], "four ways when Loro's WhatsApp is ready")
  check(all.allSatisfy(\.enabled), "all open")
  check(all[0].detail == "maria@example.com" && all[1].detail == "(301) 555-0100", "where each goes")
  let bare = L.sendOptions(customer: Customer(name: "Juan"), emailReady: true, smsReady: true, whatsappLoro: false, whatsappShare: "", es)
  check(bare.map(\.way) == [.email, .sms, .whatsappMine], "no Loro WhatsApp unless the server says so")
  check(bare[0].blocked == "Este cliente no tiene correo." && bare[1].blocked == "Este cliente no tiene celular." && bare[2].blocked == "Este cliente no tiene celular.", "nothing to send to")
  let off = L.sendOptions(customer: maria, emailReady: false, smsReady: false, whatsappLoro: false, whatsappShare: "https://wa.me/1", es)
  check(off[0].blocked == "El correo todavía no está conectado." && off[1].blocked != nil && off[2].enabled, "not connected at the server")
  check(L.SendWay.whatsappLoro.channel == "whatsapp" && L.SendWay.whatsappMine.channel == nil && L.SendWay.sms.channel == "sms", "channel names")
  check(L.sendFailure(code: "failed", way: .email, customerName: "María", es) == "No se pudo enviar. El detalle quedó en el historial.", "provider refused")
  check(L.sendFailure(code: "no_recipient", way: .sms, customerName: "María", es) == "Este cliente no tiene celular.", "no phone")
  check(L.sendFailure(code: "offline", way: .email, customerName: "María", es) == nil, "other errors use the general words")

  // The "seen" line.
  let now = ISO8601DateFormatter().date(from: "2026-12-21T12:30:00Z")!
  check(L.seenLine(customerName: "María Fernanda Rodríguez", kind: .invoice, status: .sent, viewCount: 2, lastViewedAt: "2026-12-21T09:30:00Z", es, now: now) == "María la abrió 2 veces · última vez hace 3 h", "seen twice")
  check(L.seenLine(customerName: "María", kind: .invoice, status: .sent, viewCount: 1, lastViewedAt: nil, es, now: now) == "María la abrió 1 vez", "seen once, no time")
  check(L.seenLine(customerName: "María", kind: .invoice, status: .sent, viewCount: 0, lastViewedAt: nil, es, now: now) == "María todavía no la ha abierto. Te aviso cuando la abra.", "not seen")
  check(L.seenLine(customerName: "Ana López", kind: .estimate, status: .sent, viewCount: 0, lastViewedAt: nil, es, now: now) == "Ana todavía no lo ha abierto. Te aviso cuando lo abra.", "an estimate is 'lo'")
  check(L.seenLine(customerName: "", kind: .invoice, status: .paid, viewCount: 0, lastViewedAt: nil, es, now: now) == "El cliente todavía no la ha abierto. Te aviso cuando la abra.", "no name")
  check(L.seenLine(customerName: "María", kind: .invoice, status: .draft, viewCount: 0, lastViewedAt: nil, es, now: now) == nil, "drafts have no seen line")
  check(L.seenLine(customerName: "María", kind: .invoice, status: .void, viewCount: 3, lastViewedAt: nil, es, now: now) == nil, "void has no seen line")
  check(L.seenLine(customerName: "María", kind: .invoice, status: .sent, viewCount: 1, lastViewedAt: nil, en, now: now) == "María opened it once", "English")

  // Where a document stands.
  check(L.standing(kind: .invoice, status: .sent, dueDate: "2027-01-04", paidAt: nil, paidVia: nil, acceptedAt: nil, lateFeeCents: 0, today: "2026-12-21", es) == "Vence el 4 de enero de 2027", "due")
  check(L.standing(kind: .invoice, status: .sent, dueDate: "2026-12-13", paidAt: nil, paidVia: nil, acceptedAt: nil, lateFeeCents: 2_500, today: "2026-12-21", es) == "Venció el 13 de diciembre de 2026 · incluye $25.00 de recargo", "late, with a fee")
  check(L.standing(kind: .invoice, status: .paid, dueDate: "2026-12-13", paidAt: "2026-12-19T18:20:00Z", paidVia: "manual", acceptedAt: nil, lateFeeCents: 0, today: "2026-12-21", es) == "Pagada el 19 de diciembre de 2026", "paid")
  check(L.standing(kind: .invoice, status: .paid, dueDate: "2026-12-13", paidAt: nil, paidVia: "online", acceptedAt: nil, lateFeeCents: 0, today: "2026-12-21", es) == "Pagada en línea", "paid online, no date")
  check(L.standing(kind: .estimate, status: .sent, dueDate: "2027-01-02", paidAt: nil, paidVia: nil, acceptedAt: nil, lateFeeCents: 0, today: "2027-02-01", es) == "Válido hasta el 2 de enero de 2027", "an estimate is valid until")
  check(L.standing(kind: .estimate, status: .accepted, dueDate: "2027-01-02", paidAt: nil, paidVia: nil, acceptedAt: "2026-12-05T10:00:00Z", lateFeeCents: 0, today: "2026-12-21", es) == "Aceptado el 5 de diciembre de 2026", "accepted")
  check(L.headlineCents(kind: .invoice, status: .sent, totalCents: 233_200, amountDueCents: 235_700) == 235_700, "an open invoice shows what is owed today")
  check(L.headlineCents(kind: .invoice, status: .paid, totalCents: 233_200, amountDueCents: 0) == 233_200, "a paid one shows its total")
  check(L.headlineCents(kind: .estimate, status: .sent, totalCents: 850_000, amountDueCents: 0) == 850_000, "an estimate shows its total")

  // The document's own words.
  check(L.lateFeeTerms(.none, kind: .invoice, lang: .es) == "", "no late fee, no sentence")
  check(L.lateFeeTerms(.flat(amountCents: 2_500, graceDays: 5), kind: .invoice, lang: .es) == "Recargo de $25.00 si se paga más de 5 días después del vencimiento.", "flat fee with grace")
  check(L.lateFeeTerms(.flat(amountCents: 2_500, graceDays: 0), kind: .invoice, lang: .es) == "Recargo de $25.00 si se paga después del vencimiento.", "flat fee, no grace")
  check(L.lateFeeTerms(.percent(percent: 1.5, graceDays: 0), kind: .invoice, lang: .es) == "Recargo de 1.5% al mes si se paga después del vencimiento.", "percent a month")
  check(L.lateFeeTerms(.percent(percent: 2, graceDays: 10), kind: .invoice, lang: .en) == "A late fee of 2% per month applies if paid more than 10 days after the due date.", "percent, English")
  check(L.lateFeeTerms(.flat(amountCents: 2_500, graceDays: 5), kind: .estimate, lang: .es) == "", "estimates have no late fee")
  let pay = PaymentMethods(check: .init(enabled: true, payableTo: "Pintura Hernández LLC"), zelle: .init(enabled: true, handle: "3015550199"), venmo: .init(enabled: false, handle: "@jose"), cash: .init(enabled: true))
  check(L.paymentLines(pay, lang: .es) == ["Zelle: 3015550199", "Cheque — a nombre de: Pintura Hernández LLC", "Efectivo"], "ways to pay, in the web's order, only those on")
  check(L.paymentLines(PaymentMethods(), lang: .es).isEmpty, "no ways to pay")
  check(L.businessLines(Business(name: "X", address: "1200 Main St", phone: "+13015550199")) == ["1200 Main St", "(301) 555-0199"], "business lines skip what's empty")
  check(L.quantityLine(quantity: 4, unitPriceCents: 10_000, lang: .es) == "4 × $100.00", "quantity × price")
  check(L.quantityLine(quantity: 1.5, unitPriceCents: 9_000, lang: .es) == "1.5 × $90.00", "half quantities")
  check(L.taxLabel(rate: 6, state: "MD", lang: .es) == "Impuesto (6% MD)" && L.taxLabel(rate: 6.25, state: "", lang: .en) == "Tax (6.25%)", "tax label")
  check(L.number(2) == "2" && L.number(1.5) == "1.5" && L.number(6.25) == "6.25" && L.number(400) == "400", "plain numbers")

  // People.
  check(L.initials("María Fernanda Rodríguez") == "MF", "two initials")
  check(L.initials("juan") == "J", "one name")
  check(L.initials("  ") == "?" && L.initials("") == "?", "no name")
  check(L.initials("Pintura Hernández LLC") == "PH", "a business")
  check(L.namesFitSideBySide(["Pintura Hernández LLC", "María Fernanda Rodríguez", ""]), "everyday names stand side by side")
  check(!L.namesFitSideBySide(["Construcciones y Remodelaciones", "Ana"]), "a long word stacks the two")
  check(Dates.shortWithYear("2027-01-04", lang: .es) == "4 ene 2027" && Dates.shortWithYear("2027-01-04", lang: .en) == "Jan 4, 2027", "the card's short date")
  check(L.firstName("María Fernanda Rodríguez") == "María" && L.firstName("") == "", "first name")
  check(L.clientCounts(projects: 1, documents: 2, es) == "1 proyecto · 2 facturas y estimados", "counts")
  check(L.clientCounts(projects: 0, documents: 1, es) == "1 factura o estimado", "one document")
  check(L.clientCounts(projects: 2, documents: 0, en) == "2 projects", "projects only")
  check(L.clientCounts(projects: 0, documents: 0, es) == "", "nothing yet")
  check(L.search(Sample.clients, "").count == Sample.clients.count, "no search shows everyone")
  check(L.search(Sample.clients, "maria").map(\.id) == ["c3"], "accents and case don't matter")
  check(L.search(Sample.clients, "esquina").map(\.id) == ["c3"], "company counts")
  check(L.search(Sample.clients, "555-0111").map(\.id) == ["c2"], "phone digits count")
  check(L.search(Sample.clients, "zapata").isEmpty, "no match")

  // More.
  check(L.roleName(owner: true, es) == "Dueño" && L.roleName(owner: false, es) == "Equipo", "role")
  check(L.trialLine(daysLeft: 11, es) == "Te quedan 11 días de prueba" && L.trialLine(daysLeft: 1, es) == "Te queda 1 día de prueba", "trial days")
  check(L.trialLine(daysLeft: nil, es) == nil && L.trialLine(daysLeft: 0, es) == "Tu prueba terminó" && L.trialLine(daysLeft: 0, Words(.en)) == "Your trial has ended", "no trial; zero days means it is over")
  check(L.usageLine(used: 7, limit: 20, es) == "7 de 20 facturas este mes" && L.usageLine(used: 7, limit: nil, es) == nil, "usage only with a limit")
  check(L.usageFraction(used: 7, limit: 20) == 0.35 && L.usageFraction(used: 30, limit: 20) == 1 && L.usageFraction(used: 3, limit: nil) == 0, "usage bar")

  // Chat.
  let answer = "Te deben $3,550 en 2 facturas.\nLa de Juan venció."
  check(L.wordCount(answer) == 10, "words")
  check(L.words(of: answer, upTo: 0) == "", "nothing yet")
  check(L.words(of: answer, upTo: 3) == "Te deben $3,550", "three words")
  check(L.words(of: answer, upTo: 7) == "Te deben $3,550 en 2 facturas.\nLa", "line breaks are kept")
  check(L.words(of: answer, upTo: 10) == answer && L.words(of: answer, upTo: 99) == answer, "all of it")
  check(L.question("  ¿Cuánto me deben?\n") == "¿Cuánto me deben?" && L.question(" \n ") == nil, "a question is trimmed; blank isn't one")
  check(L.question(String(repeating: "a", count: 2_500))?.count == 2_000, "at most 2,000 characters")
  check(L.chatError(APIError(code: "loro_failed", status: 502), es) == "Loro no pudo responder. Intenta de nuevo.", "Loro failed")
  check(L.chatError(APIError(code: "bad_messages", status: 400), es) == "Escribe tu pregunta primero.", "empty question")
  check(L.chatError(APIError(code: "limit_ai", status: 402), es).hasPrefix("Llegaste al límite"), "plan limit")
  check(L.chatError(APIError.offline, es).hasPrefix("No hay conexión"), "offline")

  // Web paths with a "?" or "#" survive WebPage's appendingPathComponent.
  let base = URL(string: "https://factura-eight.vercel.app")!
  func opened(_ path: String) -> String {
    let t = L.webTarget(path: path, base: base)
    // What WebPage does with them:
    return t.base.appendingPathComponent(t.path.hasPrefix("/") ? String(t.path.dropFirst()) : t.path).absoluteString
  }
  check(opened("/clients/abc") == "https://factura-eight.vercel.app/clients/abc", "plain path")
  check(opened("/settings#pagos") == "https://factura-eight.vercel.app/settings#pagos", "a section")
  check(opened("/projects/new?from=abc") == "https://factura-eight.vercel.app/projects/new?from=abc", "a query")
  check(opened("/support?lang=en") == "https://factura-eight.vercel.app/support?lang=en", "support in English")
  check(opened("/a?x=1#y") == "https://factura-eight.vercel.app/a?x=1#y", "both")

  // The models start from what they are given.
  MainActor.assumeIsolated {
    let docs = DocumentsModel(service: SampleService(), lang: .es, kind: .estimate, filter: "overdue", preloaded: Sample.list)
    check(docs.rows.allSatisfy { $0.kind == .estimate } && docs.rows.count == 2, "a preloaded list shows only its side")
    check(docs.filter == "all", "a filter the side doesn't have becomes all")
    check(docs.phase == .ready && !docs.hasMore, "ready, nothing more to load")
    check(!docs.accountEmpty && !docs.filtered, "not empty, not filtered")
    check(DocumentsModel(service: SampleService()).phase == .loading, "nothing preloaded: loading")

    let doc = DocumentModel(id: "d1", service: SampleService(), detail: Sample.detail)
    check(doc.plan.primary == .markPaid && doc.sendOptions.count == 3, "a sent invoice's page")
    check(DocumentModel(id: "d1", service: SampleService()).phase == .loading, "no detail: loading")

    let chat = ChatModel(service: SampleService(), path: "/documents", turns: Sample.chat)
    chat.draft = String(repeating: "a", count: 2_100)
    check(chat.draft.count == 2_000, "the box holds 2,000 characters")
    check(chat.turns.count == 2 && chat.canSend, "the conversation it was given")
    chat.clear()
    check(chat.turns.isEmpty, "Borrar forgets")
  }
}
