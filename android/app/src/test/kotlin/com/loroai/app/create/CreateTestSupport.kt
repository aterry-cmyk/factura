package com.loroai.app.create

import com.loroai.app.data.Answer
import com.loroai.app.data.ApiError
import com.loroai.app.data.Customer
import com.loroai.app.data.LoroJson
import com.loroai.app.data.LoroService
import com.loroai.app.data.NewDocument
import com.loroai.app.data.ParsedRequest
import com.loroai.app.data.PriceDraft
import com.loroai.app.data.PriceItem
import com.loroai.app.data.SampleService

// What the create checks share: a reply from /api/parse built the way the server sends it, and a
// stand-in server that answers what each check tells it to and remembers what it was asked.
// (native/Sources/LoroChecks/CreateChecks.swift: `parsed`, `Scripted`; PricesChecks.swift: `PriceServer`.)

/** A reply from /api/parse, built from JSON the way the server sends it. */
internal fun parsed(
  kind: String = "invoice",
  customer: String,
  prices: List<Int>,
  questions: List<String> = emptyList(),
  suggested: Boolean = false,
): ParsedRequest {
  val source = if (suggested) "suggested" else "said"
  val items = prices.mapIndexed { i, cents ->
    "{\"description\":\"Trabajo ${i + 1}\",\"quantity\":1,\"unitPriceCents\":$cents,\"source\":\"$source\",\"needsConfirm\":$suggested}"
  }
  val qs = questions.map { "{\"question\":\"$it\",\"options\":[\"Sí\",\"No\"]}" }
  val json = "{\"kind\":\"$kind\",\"customerName\":\"$customer\",\"items\":[${items.joinToString(",")}],\"notes\":\"\"," +
    "\"questions\":[${qs.joinToString(",")}],\"model\":\"m\",\"promptVersion\":\"v\"}"
  return LoroJson.decodeFromString(ParsedRequest.serializer(), json)
}

/** One call to `parse`, as the stand-in server saw it. */
internal data class ParseCall(val transcript: String, val answers: List<Answer>?)

/** Everything else is answered by `SampleService`. */
internal class Scripted(private val base: SampleService = SampleService()) : LoroService by base {
  /** What `parse` answers, in order: a `ParsedRequest` to return or an `ApiError` to throw. */
  val replies = mutableListOf<Any>()
  val parseCalls = mutableListOf<ParseCall>()
  var saveFails: ApiError? = null
  val saved = mutableListOf<NewDocument>()
  var found: List<Customer> = emptyList()
  var priceFails: ApiError? = null
  val savedPrices = mutableListOf<List<PriceDraft>>()

  override suspend fun parse(transcript: String, answers: List<Answer>?): ParsedRequest {
    parseCalls.add(ParseCall(transcript, answers))
    val reply = replies.removeAt(0)
    if (reply is ApiError) throw reply
    return reply as ParsedRequest
  }

  override suspend fun createDocument(body: NewDocument): String {
    saveFails?.let { throw it }
    saved.add(body)
    return "doc-1"
  }

  override suspend fun searchCustomers(q: String): List<Customer> = found

  override suspend fun saveMyPrices(lines: List<PriceDraft>): List<PriceItem> {
    priceFails?.let { throw it }
    savedPrices.add(lines)
    return lines.mapIndexed { n, l -> PriceItem("s${savedPrices.size}-$n", l.description, l.unit, l.unitPriceCents, l.trade ?: "") }
  }
}
