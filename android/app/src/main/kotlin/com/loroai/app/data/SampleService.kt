package com.loroai.app.data

import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonElement

// A stand-in server with believable data, for the picture run, previews and tests.
// Never used by the app itself.

class SampleService(
  /** Milliseconds each call takes, to see loading states. */
  var delayMs: Long = 0,
  var failWith: ApiError? = null,
) : LoroService {
  /** What `phoneVerify` answers: "signed_in", "new" or "link". */
  var phoneStatus: String = "new"

  private suspend fun step() {
    if (delayMs > 0) delay(delayMs)
    failWith?.let { throw it }
  }

  override suspend fun login(email: String, password: String, phoneProof: String?) = step()
  override suspend fun logout() {}
  override suspend fun signup(body: SignupBody) = step()
  override suspend fun forgot(email: String, lang: Lang) = step()
  override suspend fun phoneStart(phone: String, lang: Lang): PhoneStart {
    step()
    return PhoneStart(phone = "+1" + (Phone.digits(phone) ?: ""), resendIn = 30)
  }
  override suspend fun phoneVerify(phone: String, code: String): PhoneVerify {
    step()
    return PhoneVerify(status = phoneStatus, proof = "sample-proof", phone = phone, hint = "j•••@gmail.com")
  }
  override suspend fun me(): Me {
    step()
    return Sample.me
  }
  override suspend fun setup(body: SetupBody) = step()
  override suspend fun uploadLogo(data: ByteArray, mime: String) = step()
  override suspend fun businessHelp(wants: String) = step()
  override suspend fun saveSettings(changes: Map<String, JsonElement>) = step()
  override suspend fun parse(transcript: String, answers: List<Answer>?): ParsedRequest {
    step()
    return if (answers == null) Sample.parsed else Sample.parsed.copy(questions = emptyList())
  }
  override suspend fun transcribe(audio: ByteArray, mime: String, filename: String): String {
    step()
    return Sample.transcript
  }
  override suspend fun readPhotos(photos: List<ByteArray>): String {
    step()
    return Sample.transcript
  }
  override suspend fun searchCustomers(q: String): List<Customer> = listOf(Sample.customer.copy(address = Sample.clientAddress))
  override suspend fun createDocument(body: NewDocument): String {
    step()
    return Sample.detail.doc.id
  }
  /** What was last saved over an existing document, for tests to look at. */
  var updated: Pair<String, NewDocument>? = null
  override suspend fun updateDocument(id: String, body: NewDocument): String {
    step()
    updated = id to body
    return id
  }
  override suspend fun saveCustomerContact(id: String, phone: String?, email: String?): Customer {
    step()
    return Sample.customer.copy(phone = phone ?: Sample.customer.phone, email = email ?: Sample.customer.email)
  }
  override suspend fun scheduleSend(id: String, at: String, channel: String) = step()
  override suspend fun cancelSchedule(id: String) = step()
  override suspend fun setFollowUps(id: String, on: Boolean) = step()
  override suspend fun wip(): Wip? = null
  override suspend fun clearWip() {}
  override suspend fun documents(kind: DocKind?, status: String, q: String, page: Int): DocList {
    step()
    return if (kind == null) Sample.list else Sample.list.copy(docs = Sample.list.docs.filter { it.kind == kind })
  }
  override suspend fun document(id: String): DocDetail {
    step()
    return Sample.detail
  }
  override suspend fun setStatus(id: String, status: DocStatus, via: String?) = step()
  override suspend fun send(id: String, channel: String) = step()
  override suspend fun convert(id: String): String {
    step()
    return Sample.detail.doc.id
  }
  override suspend fun pdf(id: String): ByteArray = ByteArray(0)
  override suspend fun clients(): List<ClientCard> {
    step()
    return Sample.clients
  }
  override suspend fun myPrices(): MyPrices {
    step()
    return Sample.prices
  }
  override suspend fun saveMyPrices(lines: List<PriceDraft>): List<PriceItem> {
    step()
    return Sample.prices.items + lines.filter { it.id == null }.mapIndexed { i, l -> PriceItem("new$i", l.description, l.unit, l.unitPriceCents, l.trade ?: "") }
  }
  override suspend fun deleteMyPrice(id: String) = step()
  /** What the guide was last asked about, for tests to look at. */
  var guideAsked: List<GuideAsk> = emptyList()
  /** What the guide answers per job; a job not here gets none. */
  var guideFor: (GuideAsk) -> PriceGuide? = { ask -> Sample.guide(ask) }
  override suspend fun priceGuide(items: List<GuideAsk>): GuideAnswer {
    step()
    guideAsked = items
    return GuideAnswer(
      guides = items.map { guideFor(it) },
      yours = items.map { ask -> if (ask.description.contains("calentador", ignoreCase = true)) OwnPrice(220_000, PriceUnit.JOB, "past") else null },
      state = "MD",
    )
  }
  override suspend fun readMyPrices(text: String): List<PriceDraft> {
    step()
    return listOf(
      PriceDraft(description = "Pintura interior", unit = PriceUnit.SQFT, unitPriceCents = 300),
      PriceDraft(description = "Mano de obra", unit = PriceUnit.HOUR, unitPriceCents = 6500),
    )
  }
  /** What was sent to support, newest first, for tests to look at. */
  val sentTickets = mutableListOf<NewTicket>()
  override suspend fun supportTickets(): List<SupportTicket> {
    step()
    return Sample.tickets
  }
  override suspend fun sendSupport(ticket: NewTicket): SupportSent {
    step()
    sentTickets.add(0, ticket)
    return SupportSent(ok = true, id = "t-new", number = "S-0013")
  }
  override suspend fun chat(path: String, messages: List<ChatTurn>): String {
    step()
    return Sample.chat[1].text
  }
  override suspend fun chatSuggestions(path: String): List<String> = Sample.suggestions
  override suspend fun speak(text: String): ByteArray = throw ApiError("voice_setup", 501)
  override suspend fun registerPush(token: String) {}
  override suspend fun unregisterPush(token: String) {}
  override val web: WebSession? get() = null
}

object Sample {
  val business = Business(name = "Pintura Hernández LLC", ownerName = "José Hernández", address = "1200 Main St, Rockville, MD", phone = "+13015550199", email = "jose@pinturahernandez.com")
  val customer = Customer(name = "María Fernanda Rodríguez", company = "Restaurante La Esquina", email = "maria@example.com", phone = "+13015550100")
  /** Where María's job is; also her own saved address. */
  const val clientAddress = "812 Maple Ave, Rockville, MD 20850"

  /** What the sample guide says for a job: a range by unit; none for a repair counted one by one. */
  fun guide(ask: GuideAsk): PriceGuide? = when {
    ask.description.contains("drywall", ignoreCase = true) && ask.unit == PriceUnit.EACH -> null
    ask.unit == PriceUnit.SQFT -> PriceGuide(250, 450, "Sube con techos altos y mucha preparación.")
    ask.unit == PriceUnit.HOUR -> PriceGuide(4500, 7500, "Más con herramienta especial o trabajo de noche.")
    ask.unit == PriceUnit.ROOM -> PriceGuide(35_000, 60_000, "Depende del tamaño del cuarto y de las manos de pintura.")
    ask.unit == PriceUnit.EACH -> PriceGuide(6000, 12_000, "Sube si hay que desmontar y volver a colgar.")
    ask.description.contains("pintura", ignoreCase = true) -> PriceGuide(40_000, 90_000, "Sube con techos altos, muchos colores o mucha preparación.")
    else -> PriceGuide(180_000, 320_000, "Sube si hay que cambiar tubería o sacar permiso.")
  }

  val settings = Settings(
    name = business.name, ownerName = business.ownerName, address = business.address, phone = business.phone, email = business.email,
    lang = Lang.ES, state = "MD", dueDays = 15, reminderDays = 7,
    paymentMethods = PaymentMethods(zelle = PaymentMethods.Handle(true, "3015550199"), cash = PaymentMethods.Cash(true)),
    onboarded = true, voiceOn = true, trade = "painting",
  )
  val me = Me(
    user = Me.User(id = "u1", name = "José Hernández", email = "jose@pinturahernandez.com", isAdmin = false, role = "owner"),
    account = Me.Account(id = "a1", name = business.name, plan = "trial", planName = "Prueba gratis", status = "active", trialDaysLeft = 11),
    settings = settings,
    usage = Me.Usage(documents = 7, ai = 19, documentsLimit = 20, aiLimit = 60),
    counts = Me.Counts(clients = 12, prices = 34, whatsappLinked = true),
  )
  const val transcript = "Factura para María por pintar la sala y el comedor, cuatrocientos cincuenta, y materiales ciento veinte"
  val parsed = ParsedRequest(
    kind = DocKind.INVOICE, customerName = "María",
    items = listOf(
      DraftItem(
        description = "Pintura interior de sala y comedor", quantity = 1.0, unitPriceCents = 45_000, source = PriceSource.SAID,
        detail = "Se realizó el servicio de pintura interior en la sala y el comedor, incluyendo preparación de superficies, aplicación de pintura y acabado para un resultado limpio y uniforme.",
      ),
      DraftItem(description = "Materiales", quantity = 1.0, unitPriceCents = 12_000, source = PriceSource.SUGGESTED, basis = "No escuché este precio con claridad; confírmalo.", needsConfirm = true),
    ),
    notes = "", questions = listOf(FollowUp("¿Cuántas manos de pintura?", listOf("Una", "Dos", "Tres"))),
    model = "sample", promptVersion = "sample",
  )
  val rows = listOf(
    DocRow("d1", "F-0012", DocKind.INVOICE, DocStatus.SENT, "María Fernanda Rodríguez · Restaurante La Esquina", "Pintura de sala y comedor, Materiales", "2026-12-20", "2027-01-04", 135_000, viewCount = 2),
    DocRow("d2", "F-0011", DocKind.INVOICE, DocStatus.SENT, "Juan Pérez", "Pintura de cocina", "2026-11-28", "2026-12-13", 220_000, overdue = true, viewCount = 1),
    DocRow("d3", "F-0010", DocKind.INVOICE, DocStatus.PAID, "Carlos Gómez", "3 cuartos, Materiales", "2026-11-20", "2026-12-05", 350_000),
    DocRow("d4", "P-0007", DocKind.ESTIMATE, DocStatus.SENT, "Ana López", "Remodelación completa de baño principal", "2026-12-18", "2027-01-02", 850_000, viewCount = 3),
    DocRow("d5", "P-0006", DocKind.ESTIMATE, DocStatus.ACCEPTED, "Luis Martínez", "Piso laminado, 400 pies", "2026-12-02", "2026-12-17", 420_000),
    DocRow("d6", "F-0013", DocKind.INVOICE, DocStatus.DRAFT, "Sofía Ramírez", "Retoque de pintura exterior", "2026-12-22", "2027-01-06", 48_000),
  )
  val list = DocList(
    totals = DocList.Totals(
      owed = CountCents(2, 355_000), overdue = CountCents(1, 220_000), collected = CountCents(3, 612_000), drafts = 1,
      estimatesOpen = CountCents(1, 850_000), estimatesAccepted = CountCents(1, 420_000),
    ),
    docs = rows, total = rows.size, page = 1, pageSize = 50,
  )
  val doc = Doc(
    id = "d1", kind = DocKind.INVOICE, number = "F-0012", status = DocStatus.SENT, customer = customer, business = business, lang = Lang.ES,
    items = listOf(
      LineItem("Pintura de sala y comedor, dos manos", 1.0, 123_000, PriceSource.SAID, detail = "Servicio de pintura interior en sala y comedor: preparación de superficies, dos manos de pintura y acabado limpio."),
      LineItem("Materiales", 1.0, 12_000, PriceSource.TYPED),
    ),
    state = "MD", taxRate = 0.0, subtotalCents = 135_000, taxCents = 0, totalCents = 135_000, issueDate = "2026-12-20", dueDate = "2027-01-04", reminderDays = 7,
    lateFee = LateFee.None, paymentMethods = settings.paymentMethods, notes = "Gracias por su preferencia.", publicToken = "sampletoken",
    sentAt = "2026-12-20T15:04:00Z", lastViewedAt = "2026-12-21T09:30:00Z", viewCount = 2,
    jobAddress = clientAddress,
  )
  val detail = DocDetail(
    doc = doc,
    events = listOf(
      DocDetail.Event("viewed", "María la abrió", "2026-12-21T09:30:00Z"),
      DocDetail.Event("sent_email", "Enviada por correo", "2026-12-20T15:04:00Z"),
      DocDetail.Event("created", "Creada", "2026-12-20T15:01:00Z"),
    ),
    publicUrl = "https://factura-eight.vercel.app/i/sampletoken", whatsappShare = "https://wa.me/13015550100", emailReady = true, smsReady = true, whatsappLoro = false,
    projectId = null, amountDueCents = 135_000, lateFeeCents = 0,
  )
  /** Sent, with a send scheduled for tomorrow morning and Loro's follow-ups planned. */
  val detailScheduled = detail.copy(
    doc = doc.copy(scheduledSendAt = "2026-12-27T13:00:00Z", scheduledChannel = "sms"),
    followUps = FollowUps(on = true, sent = 1, next = FollowUps.Next(on = "2027-01-03", kind = "due_soon")),
  )

  /** A draft for a client Loro has no way to reach yet. */
  val detailNoContact = detail.copy(
    doc = doc.copy(status = DocStatus.DRAFT, number = "F-0013", customer = Customer(name = "Sofía Ramírez"), sentAt = null, lastViewedAt = null, viewCount = 0, jobAddress = ""),
    whatsappShare = "",
  )

  /** The same invoice five days late: a late charge on top, and the terms that say so. */
  val detailLate = detail.copy(
    doc = doc.copy(
      lateFee = LateFee.Flat(amountCents = 2_500, graceDays = 5), state = "MD", taxRate = 6.0, subtotalCents = 135_000, taxCents = 8_100, totalCents = 143_100,
      notes = "Garantía de 1 año en mano de obra.",
    ),
    lateFeeCents = 2_500, amountDueCents = 145_600,
  )

  /** Paid, in English, from a business with a one-word name. */
  val detailPaid = detail.copy(
    doc = doc.copy(
      status = DocStatus.PAID, lang = Lang.EN, number = "F-0010", paidAt = "2026-12-22T18:20:00Z", paidVia = "zelle",
      business = business.copy(name = "Hernandez", ownerName = "", address = "", email = "", website = ""),
      customer = Customer(name = "Carlos Gómez", phone = "+13015550144"), notes = "",
    ),
  )

  /** An estimate where everything is long: the names, the lines, the amounts. */
  val detailLong = detail.copy(
    doc = doc.copy(
      kind = DocKind.ESTIMATE, number = "P-0107", status = DocStatus.SENT,
      business = Business(
        name = "Hernández Pintura, Remodelación y Acabados Finos de Maryland LLC", ownerName = "José Guadalupe Hernández Martínez",
        address = "12000 Old Georgetown Road, Suite 1450, North Bethesda, MD 20852", phone = "+13015550199",
        email = "presupuestos@hernandezpinturayremodelacion.example", website = "hernandezpinturayremodelacion.example",
      ),
      customer = Customer(name = "María Fernanda de los Ángeles Gutiérrez Villanueva", company = "Restaurante y Cantina La Esquina del Sabor, Inc.", email = "mariafernanda.gutierrez.villanueva@laesquinadelsabor.example", phone = "+17035550142"),
      items = listOf(
        LineItem(
          "Remodelación completa de cocina comercial con campana, pisos antiderrapantes y acabados", 1.0, 98_765_400, PriceSource.SAID,
          detail = "Demolición, instalación eléctrica y de plomería, pisos epóxicos antiderrapantes, paredes de acero inoxidable, campana de extracción y pintura de todo el local.",
        ),
        LineItem("Pintura exterior del edificio", 12_500.0, 475, PriceSource.TYPED),
        LineItem("Materiales", 1.0, 12_345_678, PriceSource.TYPED),
      ),
      state = "MD", taxRate = 6.0, subtotalCents = 117_048_578, taxCents = 7_022_915, totalCents = 124_071_493,
      dueDate = "2027-01-31", notes = "Garantía de 1 año en mano de obra. El precio incluye limpieza final y retiro de escombros.",
      paymentMethods = PaymentMethods(
        zelle = PaymentMethods.Handle(true, "3015550199"),
        check = PaymentMethods.Check(true, "Hernández Pintura, Remodelación y Acabados Finos de Maryland LLC"),
        cash = PaymentMethods.Cash(true),
      ),
    ),
    amountDueCents = 124_071_493,
  )
  val clients = listOf(
    ClientCard(id = "c1", name = "Ana López", phone = "+13015550100", projects = 1, documents = 2, owedCents = 0, paidCents = 250_000),
    ClientCard(id = "c2", name = "Juan Pérez", phone = "+13015550111", documents = 1, owedCents = 220_000),
    ClientCard(id = "c3", name = "María Fernanda Rodríguez", company = "Restaurante La Esquina", email = "maria@example.com", phone = "+13015550100", documents = 3, owedCents = 135_000, paidCents = 90_000),
  )
  val prices = MyPrices(
    items = listOf(
      PriceItem("p1", "Pintura interior", PriceUnit.SQFT, 300, "painting"),
      PriceItem("p2", "Pintura de un cuarto", PriceUnit.ROOM, 45_000, "painting"),
      PriceItem("p3", "Mano de obra", PriceUnit.HOUR, 6500),
    ),
    starters = listOf(
      PriceStarter("painting.exterior", "Pintura exterior", PriceUnit.SQFT, "painting"),
      PriceStarter("painting.cabinets", "Pintura de gabinetes", PriceUnit.EACH, "painting"),
      PriceStarter("drywall.patch", "Reparación de drywall", PriceUnit.EACH, "drywall"),
      PriceStarter("drywall.hang", "Instalación de drywall", PriceUnit.SQFT, "drywall"),
    ),
  )
  val tickets = listOf(
    SupportTicket(
      id = "t2", number = "S-0012", topic = "problem", status = "answered",
      message = "Mandé la factura de María por WhatsApp y a ella no le llegó.",
      reply = "Ya lo vimos: el número de María tenía un dígito de más. Lo corregimos; mándala otra vez y le llega.",
      createdAt = "2026-12-22T15:10:00Z", answeredAt = "2026-12-22T17:42:00Z",
    ),
    SupportTicket(
      id = "t1", number = "S-0009", topic = "idea", status = "open",
      message = "Estaría bueno poder poner fotos del trabajo terminado en la factura.",
      createdAt = "2026-12-18T21:03:00Z",
    ),
  )
  val suggestions = listOf("¿Cuánto me deben?", "¿Qué facturas están vencidas?", "¿Cómo hago una factura por voz?")
  val chat = listOf(
    ChatTurn("user", "¿Cuánto me deben?"),
    ChatTurn("assistant", "Te deben $3,550 en 2 facturas. La de Juan Pérez por $2,200 venció el 13 de diciembre; la de María por $1,350 vence el 4 de enero."),
  )
}
