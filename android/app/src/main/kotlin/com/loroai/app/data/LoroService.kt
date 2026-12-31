package com.loroai.app.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// The one door to Loro's server. Every call either returns what was asked for or throws an
// ApiError the screens can put into words (`Words.error`). Screens use only this interface:
// the live client (LoroApi) and the stand-in for pictures and tests (SampleService) both do it.

class ApiError(
  /** The server's code: "wrong_login", "invalid", "limit_ai"… or "offline" / "bad_reply" from here. */
  val code: String,
  val status: Int = 0,
  /** Field-by-field problems on a 400 ("field: English message"). */
  val errors: List<String> = emptyList(),
  /** Seconds to wait before asking again (429 "wait" on a phone code). */
  val wait: Int? = null,
) : Exception(code) {
  val signedOut: Boolean get() = status == 401 && code == "signed_out"
  /** A plan limit: the app explains it rather than calling it an error. */
  val planBlock: Boolean get() = status == 402
  /** The service behind this isn't switched on at the server: fall back, never fake. */
  val notSetUp: Boolean get() = status == 501

  override fun equals(other: Any?): Boolean = other is ApiError && other.code == code && other.status == status && other.errors == errors
  override fun hashCode(): Int = code.hashCode() * 31 + status

  companion object {
    fun offline() = ApiError("offline")
  }
}

interface LoroService {
  // Signing in and out
  /** `phoneProof` connects a proven cell number to the account after a correct password. */
  suspend fun login(email: String, password: String, phoneProof: String? = null)
  suspend fun logout()
  suspend fun signup(body: SignupBody)
  suspend fun forgot(email: String, lang: Lang)
  /** Texts a 6-digit code to a US or Canada cell number. */
  suspend fun phoneStart(phone: String, lang: Lang): PhoneStart
  suspend fun phoneVerify(phone: String, code: String): PhoneVerify
  suspend fun me(): Me

  // Setup
  suspend fun setup(body: SetupBody)
  suspend fun uploadLogo(data: ByteArray, mime: String)
  suspend fun businessHelp(wants: String)
  /** Any of the keys /api/settings takes: `mapOf("lang" to JsonPrimitive("en"))`. */
  suspend fun saveSettings(changes: Map<String, JsonElement>)

  // Making a document
  suspend fun parse(transcript: String, answers: List<Answer>?): ParsedRequest
  /**
   * One turn of the voice conversation: `said` is what he just said, `transcript` everything said
   * about the job so far (this turn included), `log` the last things said by both. Talk comes back
   * as words to say; work as the draft. A server without it answers 404 or 501, and the app reads
   * the words as a job itself.
   */
  suspend fun voiceTurn(said: String, transcript: String, log: List<SpokenTurn>): VoiceReply = throw ApiError("setup", 501)
  suspend fun transcribe(audio: ByteArray, mime: String, filename: String): String
  suspend fun readPhotos(photos: List<ByteArray>): String
  suspend fun searchCustomers(q: String): List<Customer>
  /** Saves a draft and returns its id. */
  suspend fun createDocument(body: NewDocument): String
  /** Saves changes to a draft or a sent, unpaid document (PUT). Returns its id. */
  suspend fun updateDocument(id: String, body: NewDocument): String = throw ApiError("setup", 501)
  suspend fun wip(): Wip?
  suspend fun clearWip()

  // Documents
  suspend fun documents(kind: DocKind?, status: String, q: String, page: Int): DocList
  suspend fun document(id: String): DocDetail
  suspend fun setStatus(id: String, status: DocStatus, via: String? = null)
  /** `channel`: "email", "sms" or "whatsapp". */
  suspend fun send(id: String, channel: String)
  /** Estimate → a new draft invoice; returns the invoice's id. */
  suspend fun convert(id: String): String
  /**
   * Saves the client's cell number and/or email on a document (and on the saved client). A field
   * left null is not changed. Returns the client as saved.
   */
  suspend fun saveCustomerContact(id: String, phone: String?, email: String?): Customer = throw ApiError("setup", 501)
  /** Has Loro send it later. `at` is an ISO time in UTC; `channel` "email", "sms" or "whatsapp". */
  suspend fun scheduleSend(id: String, at: String, channel: String): Unit = throw ApiError("setup", 501)
  suspend fun cancelSchedule(id: String): Unit = throw ApiError("setup", 501)
  /** Switches Loro's automatic follow-ups on or off for one document. */
  suspend fun setFollowUps(id: String, on: Boolean): Unit = throw ApiError("setup", 501)
  suspend fun pdf(id: String): ByteArray
  suspend fun clients(): List<ClientCard>
  /** The business's logo as the server keeps it (PNG or JPG bytes); null when it has none. */
  suspend fun logo(): ByteArray? = null

  // His own price list. A stand-in that doesn't do price lists says so.
  suspend fun myPrices(): MyPrices = throw ApiError("setup", 501)
  /** Saves lines (adding or changing; never removing others) and returns the whole list. */
  suspend fun saveMyPrices(lines: List<PriceDraft>): List<PriceItem> = throw ApiError("setup", 501)
  suspend fun deleteMyPrice(id: String): Unit = throw ApiError("setup", 501)
  /** Turns what he said or typed ("cobro 3 el pie de pintura, 65 la hora") into lines. Saves nothing. */
  suspend fun readMyPrices(text: String): List<PriceDraft> = throw ApiError("setup", 501)
  /**
   * Loro's guide for 1 to 12 jobs: what is typical for each, and his own number when he has one.
   * Counts as one request to the assistant. A server without it answers 404.
   */
  suspend fun priceGuide(items: List<GuideAsk>): GuideAnswer = throw ApiError("setup", 501)

  // Support: messages to the Loro team. A server without it answers 404 or 501.
  /** His own messages, newest first (at most 30). */
  suspend fun supportTickets(): List<SupportTicket> = throw ApiError("setup", 501)
  suspend fun sendSupport(ticket: NewTicket): SupportSent = throw ApiError("setup", 501)

  // Loro
  suspend fun chat(path: String, messages: List<ChatTurn>): String
  suspend fun chatSuggestions(path: String): List<String>
  /** Loro's voice saying `text`: MP3 bytes. Throws 501 "voice_setup" when there is no cloud voice. */
  suspend fun speak(text: String): ByteArray
  suspend fun registerPush(token: String)
  suspend fun unregisterPush(token: String)

  /** Where Loro's web pages live and the cookie that keeps them signed in; null in previews. */
  val web: WebSession?
}

/** What a web page opened inside the app needs: the site, and the sign-in cookie's value. */
data class WebSession(val base: String, val sessionCookie: String?)

@Serializable
data class SignupBody(
  val name: String,
  /** "" is fine when signing up with a phone. */
  val email: String = "",
  /** Null when signing up with a phone (send `phoneProof` instead). */
  val password: String? = null,
  val lang: Lang,
  val profile: Profile,
  val phoneProof: String? = null,
  val invite: String? = null,
) {
  @Serializable
  data class Profile(
    /** "YYYY-MM-DD", or null when skipped. */
    val birthday: String? = null,
    val phone: String = "",
    val company: String,
    /** "invoicing" or "crm": what he wants after the 14 free days. (Older builds sent "free"; the server still takes it.) */
    val plan: String,
    val whatsapp: Boolean,
  )
}

/** The body of POST /api/setup: every business answer at once. */
data class SetupBody(
  val business: Business,
  /** "llc", "corp", "sole", "none", or null when unanswered. */
  val legalEntity: String?,
  val hasEin: Boolean?,
  /** One trade, or several joined by commas. */
  val trade: String,
  val state: String,
  /** 0 = no sales tax. */
  val taxRate: Double,
  val dueDays: Int,
  val reminderDays: Int,
  val paymentMethods: PaymentMethods,
  val country: String,
  val voiceGender: String,
  val lang: Lang,
) {
  /** The server wants `legalEntity` and `hasEin` present even when unanswered (null). */
  fun toJson(): JsonObject = buildJsonObject {
    put("business", LoroJson.encodeToJsonElement(Business.serializer(), business))
    put("legalEntity", legalEntity?.let { JsonPrimitive(it) } ?: JsonNull)
    put("hasEin", hasEin?.let { JsonPrimitive(it) } ?: JsonNull)
    put("trade", trade)
    put("state", state)
    put("taxRate", taxRate)
    put("dueDays", dueDays)
    put("reminderDays", reminderDays)
    put("paymentMethods", LoroJson.encodeToJsonElement(PaymentMethods.serializer(), paymentMethods))
    put("country", country)
    put("voiceGender", voiceGender)
    put("lang", lang.raw)
  }
}
