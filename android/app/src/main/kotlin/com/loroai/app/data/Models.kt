package com.loroai.app.data

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.buildClassSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonEncoder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.put
import java.util.UUID

// The server's data, as the app reads and writes it. Field names match the web app's JSON
// (docs/native-api-contract.md). Money is whole cents everywhere; dates are "YYYY-MM-DD".
// Every field has a default, so a field the server adds or drops never breaks the app.

@Serializable
enum class DocStatus(val raw: String) {
  @SerialName("draft") DRAFT("draft"),
  @SerialName("sent") SENT("sent"),
  @SerialName("paid") PAID("paid"),
  @SerialName("void") VOID("void"),
  @SerialName("accepted") ACCEPTED("accepted"),
}

@Serializable
enum class PriceSource(val raw: String) {
  @SerialName("said") SAID("said"),
  @SerialName("catalog") CATALOG("catalog"),
  @SerialName("suggested") SUGGESTED("suggested"),
  @SerialName("typed") TYPED("typed"),
}

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class Customer(
  val name: String = "",
  val company: String = "",
  val email: String = "",
  val phone: String = "",
  /**
   * The client's own saved address ("" when none). Only on rows from GET /api/customers; never
   * sent with a document (a job's address is the document's `jobAddress`).
   */
  @EncodeDefault(EncodeDefault.Mode.NEVER) val address: String = "",
)

@Serializable
data class Business(
  val name: String = "",
  val ownerName: String = "",
  val address: String = "",
  val phone: String = "",
  val email: String = "",
  val website: String = "",
)

@Serializable
data class LineItem(
  val description: String = "",
  val quantity: Double = 1.0,
  val unitPriceCents: Int = 0,
  val source: PriceSource = PriceSource.TYPED,
  val basis: String? = null,
  /** The professional sentences under the title (the description). Older documents have none. */
  val detail: String? = null,
) {
  val totalCents: Int get() = Money.lineTotal(quantity, unitPriceCents)
}

/** A late fee: none, a fixed amount, or a percent a month. JSON: `{ "type": "none" | "flat" | "percent", … }`. */
@Serializable(with = LateFeeSerializer::class)
sealed class LateFee {
  data object None : LateFee()
  data class Flat(val amountCents: Int, val graceDays: Int) : LateFee()
  data class Percent(val percent: Double, val graceDays: Int) : LateFee()
}

object LateFeeSerializer : KSerializer<LateFee> {
  override val descriptor: SerialDescriptor = buildClassSerialDescriptor("LateFee")

  fun toJson(value: LateFee): JsonObject = buildJsonObject {
    when (value) {
      LateFee.None -> put("type", "none")
      is LateFee.Flat -> {
        put("type", "flat"); put("amountCents", value.amountCents); put("graceDays", value.graceDays)
      }
      is LateFee.Percent -> {
        put("type", "percent"); put("percent", value.percent); put("graceDays", value.graceDays)
      }
    }
  }

  fun fromJson(o: JsonObject?): LateFee {
    if (o == null) return LateFee.None
    fun int(k: String) = (o[k] as? JsonPrimitive)?.intOrNull ?: 0
    fun dbl(k: String) = (o[k] as? JsonPrimitive)?.doubleOrNull ?: 0.0
    return when ((o["type"] as? JsonPrimitive)?.content) {
      "flat" -> LateFee.Flat(int("amountCents"), int("graceDays"))
      "percent" -> LateFee.Percent(dbl("percent"), int("graceDays"))
      else -> LateFee.None
    }
  }

  override fun serialize(encoder: Encoder, value: LateFee) {
    (encoder as JsonEncoder).encodeJsonElement(toJson(value))
  }

  override fun deserialize(decoder: Decoder): LateFee = fromJson((decoder as JsonDecoder).decodeJsonElement() as? JsonObject)
}

/** The ways a client can pay. Each is on or off, with the detail the client needs. */
@Serializable
data class PaymentMethods(
  val check: Check? = null,
  val zelle: Handle? = null,
  val venmo: Handle? = null,
  val bank: Bank? = null,
  val cash: Cash? = null,
  val card: CardLink? = null,
  val other: Other? = null,
) {
  @Serializable data class Check(val enabled: Boolean = false, val payableTo: String = "")
  @Serializable data class Handle(val enabled: Boolean = false, val handle: String = "")
  @Serializable data class Bank(val enabled: Boolean = false, val details: String = "")
  @Serializable data class Cash(val enabled: Boolean = false)
  @Serializable data class CardLink(val enabled: Boolean = false, val link: String = "")
  @Serializable data class Other(val enabled: Boolean = false, val text: String = "")

  /** True when at least one way to pay is on. */
  val anyEnabled: Boolean
    get() = check?.enabled == true || zelle?.enabled == true || venmo?.enabled == true || bank?.enabled == true ||
      cash?.enabled == true || card?.enabled == true || other?.enabled == true
}

/** The business's saved answers: what goes on every document, and how Loro talks. */
@Serializable
data class Settings(
  /** The BUSINESS name. The person's name is `Me.user.name`. */
  val name: String = "",
  val ownerName: String = "",
  val address: String = "",
  val phone: String = "",
  val email: String = "",
  val website: String = "",
  val hasLogo: Boolean = false,
  val lang: Lang = Lang.ES,
  val state: String = "",
  val taxEnabled: Boolean = false,
  val taxRate: Double = 0.0,
  val dueDays: Int = 15,
  val reminderDays: Int = 7,
  val lateFee: LateFee = LateFee.None,
  val paymentMethods: PaymentMethods = PaymentMethods(),
  val onboarded: Boolean = false,
  val country: String = "US",
  val voiceOn: Boolean = false,
  val voiceGender: String = "male",
  val voiceName: String = "",
  /** One trade ("painting") or several, comma-separated ("painting,drywall"). */
  val trade: String = "",
  val legalEntity: String? = null,
  val hasEin: Boolean? = null,
  val stripeReady: Boolean = false,
) {
  val business: Business get() = Business(name, ownerName, address, phone, email, website)
}

/** A saved invoice or estimate, in full. */
@Serializable
data class Doc(
  val id: String = "",
  val kind: DocKind = DocKind.INVOICE,
  val number: String = "",
  val status: DocStatus = DocStatus.DRAFT,
  val customer: Customer = Customer(),
  val business: Business = Business(),
  val lang: Lang = Lang.ES,
  val items: List<LineItem> = emptyList(),
  val state: String = "",
  val taxRate: Double = 0.0,
  val subtotalCents: Int = 0,
  val taxCents: Int = 0,
  val totalCents: Int = 0,
  val issueDate: String = "",
  val dueDate: String = "",
  val reminderDays: Int = 0,
  val lateFee: LateFee = LateFee.None,
  val paymentMethods: PaymentMethods = PaymentMethods(),
  val notes: String = "",
  val publicToken: String = "",
  val sentAt: String? = null,
  val lastViewedAt: String? = null,
  val viewCount: Int? = null,
  val paidAt: String? = null,
  val acceptedAt: String? = null,
  val paidVia: String? = null,
  /** When Loro will send it by itself (ISO time, UTC); null when nothing is scheduled. */
  val scheduledSendAt: String? = null,
  /** How the scheduled send goes out: "email", "sms" or "whatsapp". */
  val scheduledChannel: String? = null,
  /** Where the work is done, one line; "" when none (and from servers that don't send it). */
  val jobAddress: String = "",
)

/** One row in Facturas or Estimados (GET /api/app/documents). */
@Serializable
data class DocRow(
  val id: String = "",
  val number: String = "",
  val kind: DocKind = DocKind.INVOICE,
  val status: DocStatus = DocStatus.DRAFT,
  /** "Name · Company", ready to show. */
  val customer: String = "",
  /** The items' descriptions, joined. */
  val summary: String = "",
  val issueDate: String = "",
  val dueDate: String = "",
  val totalCents: Int = 0,
  val overdue: Boolean = false,
  val viewCount: Int = 0,
  /** When Loro will send it by itself; null when nothing is scheduled. */
  val scheduledSendAt: String? = null,
)

@Serializable
data class CountCents(val count: Int = 0, val cents: Int = 0)

/** GET /api/app/documents: the numbers at the top, and one page of rows. */
@Serializable
data class DocList(
  val totals: Totals = Totals(),
  val docs: List<DocRow> = emptyList(),
  val total: Int = 0,
  val page: Int = 1,
  val pageSize: Int = 50,
) {
  @Serializable
  data class Totals(
    val owed: CountCents = CountCents(),
    val overdue: CountCents = CountCents(),
    val collected: CountCents = CountCents(),
    val drafts: Int = 0,
    val estimatesOpen: CountCents = CountCents(),
    val estimatesAccepted: CountCents = CountCents(),
  )
}

/** GET /api/app/documents/<id>: the document and everything its page needs. */
@Serializable
data class DocDetail(
  val doc: Doc = Doc(),
  val events: List<Event> = emptyList(),
  /** What the client opens: `<site>/i/<token>`. */
  val publicUrl: String = "",
  /** A wa.me link that opens the owner's own WhatsApp with the message written; "" without a phone. */
  val whatsappShare: String = "",
  val emailReady: Boolean = false,
  val smsReady: Boolean = false,
  /** Loro's own WhatsApp number can send this one. */
  val whatsappLoro: Boolean = false,
  val projectId: String? = null,
  val amountDueCents: Int = 0,
  val lateFeeCents: Int = 0,
  /** Loro's automatic follow-ups for this document; null from a server that doesn't have them yet. */
  val followUps: FollowUps? = null,
) {
  @Serializable
  data class Event(
    val kind: String = "",
    /** The line to show, already in the account's language. */
    val text: String = "",
    val at: String = "",
  )
}

/** A client with what they owe (GET /api/app/clients). */
@Serializable
data class ClientCard(
  val id: String = "",
  val name: String = "",
  val company: String = "",
  val email: String = "",
  val phone: String = "",
  val projects: Int = 0,
  val documents: Int = 0,
  val owedCents: Int = 0,
  val paidCents: Int = 0,
)

/** GET /api/me: who is signed in and what their account can do. */
@Serializable
data class Me(
  val user: User = User(),
  val account: Account = Account(),
  val settings: Settings = Settings(),
  val flags: Flags = Flags(),
  val usage: Usage = Usage(),
  val counts: Counts = Counts(),
  val tourDone: Boolean = true,
) {
  @Serializable
  data class User(
    val id: String = "",
    val name: String = "",
    val email: String = "",
    val isAdmin: Boolean = false,
    /** "owner" or "member". */
    val role: String = "owner",
  )

  @Serializable
  data class Account(
    val id: String = "",
    val name: String = "",
    /** trial, free, invoicing, crm or comped. */
    val plan: String = "free",
    val planName: String = "Gratis",
    val status: String = "active",
    val trialDaysLeft: Int? = null,
  )

  /** What is switched on at the server. The app never fakes what's off. */
  @Serializable
  data class Flags(
    val ai: Boolean = true,
    val voice: Boolean = true,
    val transcribe: Boolean = true,
    val email: Boolean = true,
    val sms: Boolean = true,
    val demo: Boolean = false,
  )

  @Serializable
  data class Usage(val documents: Int = 0, val ai: Int = 0, val documentsLimit: Int? = null, val aiLimit: Int? = null)

  @Serializable
  data class Counts(val clients: Int = 0, val prices: Int = 0, val whatsappLinked: Boolean = false)

  val lang: Lang get() = settings.lang
  val isOwner: Boolean get() = user.role == "owner"
}

// MARK: Creating a document

/** A line Loro wrote from the words (POST /api/parse). */
@Serializable
data class DraftItem(
  val description: String = "",
  val quantity: Double = 1.0,
  val unitPriceCents: Int = 0,
  val source: PriceSource = PriceSource.TYPED,
  val basis: String? = null,
  val needsConfirm: Boolean = false,
  /** The professional sentences Loro wrote under the title. */
  val detail: String? = null,
)

@Serializable
data class FollowUp(val question: String = "", val options: List<String> = emptyList())

@Serializable
data class ParsedRequest(
  val kind: DocKind = DocKind.INVOICE,
  val customerName: String = "",
  val items: List<DraftItem> = emptyList(),
  val notes: String = "",
  val questions: List<FollowUp> = emptyList(),
  val model: String = "",
  val promptVersion: String = "",
  /** The job's address when he said one, word for word; "" otherwise (the server never completes it). */
  val jobAddress: String = "",
  /**
   * What Loro says out loud about this draft, in his own words (the server checked every amount
   * in it). Missing from older servers, or when the line didn't pass: the app says its plain summary.
   * With questions, it is his lead-in plus the first question.
   */
  val say: String? = null,
)

/** One thing said in the voice conversation, kept so Loro's next answer follows from it. `who` is "owner" or "loro". */
@Serializable
data class SpokenTurn(val who: String, val text: String)

/** What came back for one turn of talking to Loro (POST /api/voice/turn). */
@Serializable(with = VoiceReplySerializer::class)
sealed class VoiceReply {
  /** It was talk (thanks, a question, something he didn't catch): Loro says this and keeps listening. */
  data class Talk(val say: String) : VoiceReply()
  /** It was work: the draft, or the questions before it, with Loro's words in `parsed.say`. */
  data class Job(val parsed: ParsedRequest) : VoiceReply()
}

object VoiceReplySerializer : KSerializer<VoiceReply> {
  override val descriptor: SerialDescriptor = buildClassSerialDescriptor("VoiceReply")

  override fun deserialize(decoder: Decoder): VoiceReply {
    val json = decoder as JsonDecoder
    val o = json.decodeJsonElement() as? JsonObject ?: return VoiceReply.Talk("")
    val intent = (o["intent"] as? JsonPrimitive)?.content
    val parsed = o["parsed"]
    if (intent == "job" && parsed != null) return VoiceReply.Job(json.json.decodeFromJsonElement(ParsedRequest.serializer(), parsed))
    // "chat" and "again" are both something to say and then listen.
    val say = o["say"] as? JsonPrimitive
    return VoiceReply.Talk(if (say != null && say.isString) say.content else "")
  }

  override fun serialize(encoder: Encoder, value: VoiceReply) {
    val json = encoder as JsonEncoder
    json.encodeJsonElement(
      buildJsonObject {
        when (value) {
          is VoiceReply.Talk -> {
            put("intent", "chat"); put("say", value.say)
          }
          is VoiceReply.Job -> {
            put("intent", "job"); put("parsed", json.json.encodeToJsonElement(ParsedRequest.serializer(), value.parsed))
          }
        }
      },
    )
  }
}

@Serializable
data class Answer(val question: String, val answer: String)

/** The body of POST /api/documents, exactly as the server checks it. */
@Serializable
data class NewDocument(
  val kind: DocKind,
  /** The DOCUMENT's language (what the client reads). */
  val lang: Lang,
  val customer: Customer,
  val business: Business,
  val items: List<Item>,
  val state: String,
  val taxEnabled: Boolean,
  val taxRate: Double,
  val dueDays: Int,
  val reminderDays: Int,
  val lateFee: LateFee,
  val paymentMethods: PaymentMethods,
  val notes: String,
  val transcript: String,
  /** From ParsedRequest; null for hand-typed documents. */
  val ai: AI? = null,
  /** Where the work is done. Always sent: on an edit, "" takes the address off. */
  val jobAddress: String = "",
) {
  @Serializable
  data class Item(
    val description: String,
    val quantity: Double,
    val unitPriceCents: Int,
    val source: PriceSource,
    val basis: String? = null,
    val confirmed: Boolean = true,
    val detail: String? = null,
  )

  @Serializable
  data class AI(val model: String, val promptVersion: String)
}

/** Work left half done (GET /api/wip). */
@Serializable
data class Wip(val label: String = "", val updatedAt: String = "")

/** One turn in a chat with Loro. `role` is "user" or "assistant". */
@Serializable
data class ChatTurn(
  val role: String,
  val text: String,
  @Transient val id: String = UUID.randomUUID().toString(),
) {
  val mine: Boolean get() = role == "user"
}

// MARK: Signing in with a phone

/** POST /api/auth/phone/start. */
@Serializable
data class PhoneStart(val ok: Boolean = true, val phone: String = "", val resendIn: Int = 30)

/**
 * POST /api/auth/phone/verify. `status`: "signed_in" (he is in), "new" (no account: go on to the
 * sign-up questions and finish with `proof`), or "link" (an account has this number but never
 * proved it: sign in once with the email, `hint`, and send `proof` along).
 */
@Serializable
data class PhoneVerify(val status: String = "", val proof: String = "", val phone: String = "", val hint: String = "")

// MARK: Support

/** One message he sent to the Loro team from Más → Soporte, and what they answered. */
@Serializable
data class SupportTicket(
  val id: String = "",
  /** "S-0012" */
  val number: String = "",
  /** "problem", "question" or "idea". */
  val topic: String = "problem",
  val message: String = "",
  /** "open", "answered" or "closed". */
  val status: String = "open",
  /** The team's answer; "" until there is one. */
  val reply: String = "",
  val createdAt: String = "",
  val answeredAt: String? = null,
)

/** The body of POST /api/support. */
@Serializable
data class NewTicket(
  /** 5 to 2000 characters. */
  val message: String,
  val topic: String = "problem",
  /** Where he was, at most 80 characters. */
  val screen: String? = null,
  /** At most 40 characters. */
  val appVersion: String? = null,
  /** At most 80 characters. */
  val device: String? = null,
)

/** What POST /api/support answers. */
@Serializable
data class SupportSent(val ok: Boolean = true, val id: String = "", val number: String = "")

// MARK: Follow-ups

/** Where Loro's automatic follow-ups stand for one document. */
@Serializable
data class FollowUps(
  /** The owner can switch them off for one document. */
  val on: Boolean = true,
  /** How many Loro has sent so far. */
  val sent: Int = 0,
  /** The next one planned; null when nothing more is, or when they are off. */
  val next: Next? = null,
) {
  @Serializable
  data class Next(
    /** The day, "2027-01-03". */
    val on: String = "",
    /** "unopened", "due_soon", "due", "overdue" or "expiring". */
    val kind: String = "",
  )
}
