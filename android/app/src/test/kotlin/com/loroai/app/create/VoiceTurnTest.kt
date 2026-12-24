package com.loroai.app.create

import com.loroai.app.data.FollowUp
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroJson
import com.loroai.app.data.ParsedRequest
import com.loroai.app.data.Sample
import com.loroai.app.data.SampleService
import com.loroai.app.data.SpokenTurn
import com.loroai.app.data.VoiceReply
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Talking to Loro: what the server answers for a turn, and Loro's own words reaching the app. */
class VoiceTurnTest {
  private fun reply(json: String): VoiceReply = LoroJson.decodeFromString(VoiceReply.serializer(), json)

  private val job = """{"intent":"job","parsed":{"kind":"invoice","customerName":"Ana","items":[{"description":"Pintura interior de sala","detail":"Se realizó la pintura.","quantity":1,"unitPriceCents":120000,"source":"said","needsConfirm":false}],"notes":"","questions":[],"say":"Ya quedó la de Ana: la pintura de la sala, ${'$'}1,200.","model":"m","promptVersion":"v"}}"""

  private fun parsedJob(): ParsedRequest = (reply(job) as VoiceReply.Job).parsed

  private fun model() = CreateModel(SampleService(), Sample.settings, Lang.ES)

  @Test
  fun talkComesBackAsWordsToSay() {
    assertEquals(VoiceReply.Talk("¡De nada, causa!"), reply("""{"intent":"chat","say":"¡De nada, causa!"}"""))
    // "again" (he meant work but it couldn't be read) is said like talk.
    assertEquals(VoiceReply.Talk("Perdón, no te agarré bien."), reply("""{"intent":"again","say":"Perdón, no te agarré bien."}"""))
    // Nothing to say, or something the app doesn't know yet: talk with no words (the session says its own line).
    assertEquals(VoiceReply.Talk(""), reply("""{"intent":"chat"}"""))
    assertEquals(VoiceReply.Talk(""), reply("""{"intent":"something new","say":null}"""))
  }

  @Test
  fun aJobComesWithItsDraftAndLorosOwnWords() {
    val parsed = parsedJob()
    assertEquals("Ya quedó la de Ana: la pintura de la sala, ${'$'}1,200.", parsed.say)
    assertEquals("Ana", parsed.customerName)
    assertEquals(120_000, parsed.items[0].unitPriceCents)
    // An answer from /api/parse on an older server has no `say`.
    val old = LoroJson.decodeFromString(ParsedRequest.serializer(), """{"kind":"invoice","customerName":"Ana","items":[],"notes":"","questions":[],"model":"m","promptVersion":"v"}""")
    assertNull(old.say)
  }

  @Test
  fun whatTheAppSendsForATurn() {
    val log = listOf(SpokenTurn("owner", "gracias Loro"), SpokenTurn("loro", "¡De nada!"))
    assertEquals(
      """[{"who":"owner","text":"gracias Loro"},{"who":"loro","text":"¡De nada!"}]""",
      LoroJson.encodeToString(ListSerializer(SpokenTurn.serializer()), log),
    )
  }

  @Test
  fun theDraftIsReadyAndLoroSaysHisOwnWordsNotTheTemplate() {
    val m = model()
    val out = m.take(parsedJob(), transcript = "pinté la sala de Ana 1200", chosenKind = null)
    assertEquals(CreateOutcome.Ready("Ya quedó la de Ana: la pintura de la sala, ${'$'}1,200."), out)
    assertEquals(CreatePhase.Review, m.phase)
    assertEquals("Pintura interior de sala", m.draft.lines.first().description)
    assertEquals("pinté la sala de Ana 1200", m.draft.transcript)
    assertTrue(m.spoken)
    assertNull(m.spokenLead)
  }

  @Test
  fun withoutHisWordsThePlainSummaryIsSaid() {
    // An older server, or a line that didn't pass the server's check.
    val out = model().take(parsedJob().copy(say = null), transcript = "x y z", chosenKind = null)
    assertTrue(out is CreateOutcome.Ready && out.summary.startsWith("Listo. Una factura para Ana"))
    val blank = model().take(parsedJob().copy(say = "   "), transcript = "x y z", chosenKind = null)
    assertTrue(blank is CreateOutcome.Ready && blank.summary.startsWith("Listo. Una factura para Ana"))
  }

  @Test
  fun withQuestionsLoroLeadsIntoTheFirstOneInHisOwnWords() {
    val questions = listOf(FollowUp("¿Cuántas manos?", listOf("Una", "Dos")))
    val asking = parsedJob().copy(questions = questions, say = "Va, una cosita: ¿cuántas manos fueron?")
    val m = model()
    assertEquals(CreateOutcome.Questions(questions), m.take(asking, transcript = "pinté la sala", chosenKind = null))
    assertEquals("Va, una cosita: ¿cuántas manos fueron?", m.spokenLead)
    assertEquals(CreatePhase.Questions, m.phase)
    // A later reading without questions doesn't keep the old lead-in.
    m.take(parsedJob(), transcript = "pinté la sala de Ana 1200", chosenKind = null)
    assertNull(m.spokenLead)
  }

  @Test
  fun onItIsOnlySaidWhenTheWordsLookLikeAJob() {
    // An amount, the word, or a long sentence.
    assertTrue(CreateRules.likelyJob("pinté la sala de Ana 1200"))
    assertTrue(CreateRules.likelyJob("hazme una factura"))
    assertTrue(CreateRules.likelyJob("Necesito una COTIZACIÓN, porfa"))
    assertTrue(CreateRules.likelyJob("an estimate for Ann"))
    assertTrue(CreateRules.likelyJob("le cambié la chapa a la puerta de doña Marta ayer"))
    // Talk isn't.
    assertFalse(CreateRules.likelyJob("gracias Loro"))
    assertFalse(CreateRules.likelyJob("oye cómo estás"))
    assertFalse(CreateRules.likelyJob(""))
    // "facturas" inside another word doesn't count; seven words don't either.
    assertFalse(CreateRules.likelyJob("refacturación"))
    assertFalse(CreateRules.likelyJob("una dos tres cuatro cinco seis siete"))
    assertTrue(CreateRules.likelyJob("una dos tres cuatro cinco seis siete ocho"))
  }
}
