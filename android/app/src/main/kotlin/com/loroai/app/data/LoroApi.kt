package com.loroai.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/** The one JSON reader and writer: unknown fields are skipped, missing ones take their default, nulls are left out. */
val LoroJson: Json = Json {
  ignoreUnknownKeys = true
  coerceInputValues = true
  explicitNulls = false
  encodeDefaults = true
  isLenient = true
}

/** Where the sign-in (the server's `loro_session` cookie value) is kept between launches. */
interface SessionStore {
  var token: String?
}

/** Keeps the sign-in in memory only: tests and previews. */
class MemorySessionStore(override var token: String? = null) : SessionStore

/**
 * The live client. Sign-in is the server's own session cookie (`loro_session`), kept in a
 * [SessionStore] and sent with every request; there is no other credential.
 */
class LoroApi(
  base: String = DEFAULT_BASE,
  private val store: SessionStore = MemorySessionStore(),
  client: OkHttpClient? = null,
) : LoroService {
  val base: HttpUrl = base.trimEnd('/').toHttpUrl()

  private val jar = object : CookieJar {
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
      for (c in cookies) {
        if (c.name != COOKIE) continue
        // Signing out clears the cookie: an empty value or a date in the past.
        store.token = if (c.value.isEmpty() || c.expiresAt < System.currentTimeMillis()) null else c.value
      }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
      val token = store.token
      if (token.isNullOrEmpty() || url.host != this@LoroApi.base.host) return emptyList()
      return listOf(Cookie.Builder().name(COOKIE).value(token).domain(url.host).path("/").build())
    }
  }

  // Made on first use, not at construction (so the client can be built before any network is needed).
  private val http: OkHttpClient by lazy {
    (client?.newBuilder() ?: OkHttpClient.Builder())
      .cookieJar(jar)
      .connectTimeout(20, TimeUnit.SECONDS)
      .readTimeout(75, TimeUnit.SECONDS)
      .writeTimeout(75, TimeUnit.SECONDS)
      // Reading plans can take two minutes on the server.
      .callTimeout(130, TimeUnit.SECONDS)
      .build()
  }

  /** True when a session is stored. The server still has the last word (401 → signed out). */
  val hasSession: Boolean get() = !store.token.isNullOrEmpty()

  override val web: WebSession get() = WebSession(base.toString().trimEnd('/'), store.token)

  fun url(path: String, query: Map<String, String> = emptyMap()): HttpUrl {
    val b = base.newBuilder().addPathSegments(path.trimStart('/'))
    for ((k, v) in query.toSortedMap()) if (v.isNotEmpty()) b.addQueryParameter(k, v)
    return b.build()
  }

  // MARK: Plumbing

  @Serializable
  private data class Failure(val error: String? = null, val errors: List<String>? = null, val wait: Int? = null)

  private val jsonType = "application/json; charset=utf-8".toMediaType()

  private suspend fun raw(method: String, path: String, query: Map<String, String> = emptyMap(), body: RequestBody? = null): ByteArray =
    withContext(Dispatchers.IO) {
      val request = Request.Builder()
        .url(url(path, query))
        .header("User-Agent", USER_AGENT)
        .header("Accept", "application/json")
        .method(method, body ?: if (method == "GET") null else ByteArray(0).toRequestBody(null))
        .build()
      val response = try {
        http.newCall(request).execute()
      } catch (_: Exception) {
        throw ApiError.offline()
      }
      response.use { r ->
        val bytes = try {
          r.body.bytes()
        } catch (_: Exception) {
          throw ApiError.offline()
        }
        if (r.code !in 200..299) {
          val f = try {
            LoroJson.decodeFromString(Failure.serializer(), bytes.toString(Charsets.UTF_8))
          } catch (_: Exception) {
            null
          }
          // A session the server no longer knows: forget it here too.
          if (r.code == 401 && f?.error == "signed_out") store.token = null
          throw ApiError(f?.error ?: "failed", r.code, f?.errors ?: emptyList(), f?.wait)
        }
        bytes
      }
    }

  private fun json(element: JsonElement): RequestBody = element.toString().toRequestBody(jsonType)
  private fun <T> json(serializer: KSerializer<T>, value: T): RequestBody = LoroJson.encodeToString(serializer, value).toRequestBody(jsonType)

  private fun <T> read(serializer: KSerializer<T>, bytes: ByteArray): T = try {
    LoroJson.decodeFromString(serializer, bytes.toString(Charsets.UTF_8))
  } catch (_: Exception) {
    throw ApiError("bad_reply", 200)
  }

  private suspend fun <T> get(serializer: KSerializer<T>, path: String, query: Map<String, String> = emptyMap()): T =
    read(serializer, raw("GET", path, query))

  /** One or more files as a multipart form. */
  private suspend fun upload(path: String, field: String, files: List<Triple<ByteArray, String, String>>): ByteArray {
    val form = MultipartBody.Builder().setType(MultipartBody.FORM)
    for ((data, mime, name) in files) form.addFormDataPart(field, name, data.toRequestBody(mime.toMediaType()))
    return raw("POST", path, body = form.build())
  }

  @Serializable private data class Created(val id: String = "")
  @Serializable private data class CustomerReply(val customer: Customer = Customer())
  @Serializable private data class Heard(val text: String = "")
  @Serializable private data class WipReply(val wip: Wip? = null)
  @Serializable private data class ClientsReply(val clients: List<ClientCard> = emptyList())
  @Serializable private data class PricesBody(val items: List<PriceDraft>)
  @Serializable private data class PricesReply(val items: List<PriceItem> = emptyList())
  @Serializable private data class DraftsReply(val items: List<PriceDraft> = emptyList())
  @Serializable private data class GuideBody(val items: List<GuideAsk>)
  @Serializable private data class ParseBody(val transcript: String, val answers: List<Answer>? = null)
  @Serializable private data class TurnBody(val said: String, val transcript: String, val log: List<SpokenTurn>)
  @Serializable private data class StatusBody(val status: DocStatus, val via: String? = null)
  @Serializable private data class ChatBody(val path: String, val messages: List<ChatTurn>)
  @Serializable private data class ChatReply(val reply: String = "")
  @Serializable private data class TicketsReply(val tickets: List<SupportTicket> = emptyList())
  @Serializable private data class Suggestions(val suggestions: List<String> = emptyList())

  // MARK: Signing in and out

  override suspend fun login(email: String, password: String, phoneProof: String?) {
    raw("POST", "api/login", body = json(buildJsonObject {
      put("email", email.trim().lowercase())
      put("password", password)
      if (phoneProof != null) put("phoneProof", phoneProof)
    }))
  }

  override suspend fun logout() {
    try {
      raw("POST", "api/logout")
    } finally {
      store.token = null
    }
  }

  override suspend fun signup(body: SignupBody) {
    raw("POST", "api/signup", body = json(SignupBody.serializer(), body))
  }

  override suspend fun forgot(email: String, lang: Lang) {
    raw("POST", "api/forgot", body = json(buildJsonObject { put("email", email.trim()); put("lang", lang.raw) }))
  }

  override suspend fun phoneStart(phone: String, lang: Lang): PhoneStart =
    read(PhoneStart.serializer(), raw("POST", "api/auth/phone/start", body = json(buildJsonObject { put("phone", phone); put("lang", lang.raw) })))

  override suspend fun phoneVerify(phone: String, code: String): PhoneVerify =
    read(PhoneVerify.serializer(), raw("POST", "api/auth/phone/verify", body = json(buildJsonObject { put("phone", phone); put("code", code) })))

  override suspend fun me(): Me = get(Me.serializer(), "api/me")

  // MARK: Setup

  override suspend fun setup(body: SetupBody) {
    raw("POST", "api/setup", body = json(body.toJson()))
  }

  override suspend fun uploadLogo(data: ByteArray, mime: String) {
    upload("api/settings/logo", "logo", listOf(Triple(data, mime, if (mime == "image/png") "logo.png" else "logo.jpg")))
  }

  override suspend fun businessHelp(wants: String) {
    raw("POST", "api/business-help", body = json(buildJsonObject { put("wants", wants) }))
  }

  override suspend fun saveSettings(changes: Map<String, JsonElement>) {
    raw("POST", "api/settings", body = json(JsonObject(changes)))
  }

  // MARK: Making a document

  override suspend fun parse(transcript: String, answers: List<Answer>?): ParsedRequest =
    read(ParsedRequest.serializer(), raw("POST", "api/parse", body = json(ParseBody.serializer(), ParseBody(transcript, answers))))

  override suspend fun voiceTurn(said: String, transcript: String, log: List<SpokenTurn>): VoiceReply =
    read(VoiceReply.serializer(), raw("POST", "api/voice/turn", body = json(TurnBody.serializer(), TurnBody(said, transcript, log.takeLast(8)))))

  override suspend fun transcribe(audio: ByteArray, mime: String, filename: String): String =
    read(Heard.serializer(), upload("api/transcribe", "audio", listOf(Triple(audio, mime, filename)))).text.trim()

  override suspend fun readPhotos(photos: List<ByteArray>): String =
    read(Heard.serializer(), upload("api/read-photo", "photos", photos.mapIndexed { i, p -> Triple(p, "image/jpeg", "foto${i + 1}.jpg") })).text

  override suspend fun searchCustomers(q: String): List<Customer> {
    if (q.trim().length < 2) return emptyList()
    return get(ListSerializer(Customer.serializer()), "api/customers", mapOf("q" to q))
  }

  override suspend fun createDocument(body: NewDocument): String =
    read(Created.serializer(), raw("POST", "api/documents", body = json(NewDocument.serializer(), body))).id

  override suspend fun updateDocument(id: String, body: NewDocument): String =
    read(Created.serializer(), raw("PUT", "api/documents/$id", body = json(NewDocument.serializer(), body))).id.ifEmpty { id }

  override suspend fun wip(): Wip? = get(WipReply.serializer(), "api/wip").wip

  override suspend fun clearWip() {
    raw("DELETE", "api/wip")
  }

  // MARK: Documents

  override suspend fun documents(kind: DocKind?, status: String, q: String, page: Int): DocList =
    get(
      DocList.serializer(), "api/app/documents",
      mapOf("kind" to (kind?.raw ?: ""), "status" to (if (status == "all") "" else status), "q" to q, "page" to (if (page > 1) page.toString() else "")),
    )

  override suspend fun document(id: String): DocDetail = get(DocDetail.serializer(), "api/app/documents/$id")

  override suspend fun setStatus(id: String, status: DocStatus, via: String?) {
    raw("POST", "api/documents/$id/status", body = json(StatusBody.serializer(), StatusBody(status, via)))
  }

  override suspend fun send(id: String, channel: String) {
    raw("POST", "api/documents/$id/send", body = json(buildJsonObject { put("channel", channel) }))
  }

  override suspend fun convert(id: String): String = read(Created.serializer(), raw("POST", "api/documents/$id/convert", body = json(buildJsonObject { }))).id

  override suspend fun saveCustomerContact(id: String, phone: String?, email: String?): Customer =
    read(
      CustomerReply.serializer(),
      raw("PATCH", "api/documents/$id/customer", body = json(buildJsonObject {
        if (phone != null) put("phone", phone)
        if (email != null) put("email", email)
      })),
    ).customer

  override suspend fun scheduleSend(id: String, at: String, channel: String) {
    raw("POST", "api/documents/$id/schedule", body = json(buildJsonObject { put("at", at); put("channel", channel) }))
  }

  override suspend fun cancelSchedule(id: String) {
    raw("DELETE", "api/documents/$id/schedule")
  }

  override suspend fun setFollowUps(id: String, on: Boolean) {
    raw("PATCH", "api/documents/$id/follow-ups", body = json(buildJsonObject { put("on", on) }))
  }

  override suspend fun pdf(id: String): ByteArray = raw("GET", "api/documents/$id/pdf")

  override suspend fun clients(): List<ClientCard> = get(ClientsReply.serializer(), "api/app/clients").clients

  override suspend fun logo(): ByteArray? = try {
    raw("GET", "api/settings/logo").takeIf { it.isNotEmpty() }
  } catch (e: ApiError) {
    // No logo saved: the server says so with a 404.
    if (e.status == 404) null else throw e
  }

  // MARK: His own price list

  override suspend fun myPrices(): MyPrices = get(MyPrices.serializer(), "api/my-prices")

  override suspend fun saveMyPrices(lines: List<PriceDraft>): List<PriceItem> =
    read(PricesReply.serializer(), raw("PUT", "api/my-prices", body = json(PricesBody.serializer(), PricesBody(lines)))).items

  override suspend fun deleteMyPrice(id: String) {
    raw("DELETE", "api/my-prices/$id")
  }

  override suspend fun readMyPrices(text: String): List<PriceDraft> =
    read(DraftsReply.serializer(), raw("POST", "api/my-prices/parse", body = json(buildJsonObject { put("text", text.take(2000)) }))).items

  override suspend fun priceGuide(items: List<GuideAsk>): GuideAnswer =
    read(GuideAnswer.serializer(), raw("POST", "api/prices/guide", body = json(GuideBody.serializer(), GuideBody(items))))

  // MARK: Support

  override suspend fun supportTickets(): List<SupportTicket> = get(TicketsReply.serializer(), "api/support").tickets

  override suspend fun sendSupport(ticket: NewTicket): SupportSent =
    read(SupportSent.serializer(), raw("POST", "api/support", body = json(NewTicket.serializer(), ticket)))

  // MARK: Loro

  override suspend fun chat(path: String, messages: List<ChatTurn>): String =
    read(ChatReply.serializer(), raw("POST", "api/loro", body = json(ChatBody.serializer(), ChatBody(path, messages.takeLast(20))))).reply

  override suspend fun chatSuggestions(path: String): List<String> = get(Suggestions.serializer(), "api/loro", mapOf("path" to path)).suggestions

  override suspend fun speak(text: String): ByteArray = raw("POST", "api/speak", body = json(buildJsonObject { put("text", text.take(1500)) }))

  override suspend fun registerPush(token: String) {
    raw("POST", "api/push/register", body = json(buildJsonObject { put("token", token) }))
  }

  override suspend fun unregisterPush(token: String) {
    raw("DELETE", "api/push/register", body = json(buildJsonObject { put("token", token) }))
  }

  companion object {
    const val DEFAULT_BASE = "https://factura-eight.vercel.app"
    const val COOKIE = "loro_session"
    /** Sent with every request, so the server (and the web pages opened inside the app) know it's the app. */
    const val USER_AGENT = "LoroNative/1 (Android)"
  }
}
