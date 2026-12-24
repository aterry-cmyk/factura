package com.loroai.app.onboarding

import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import java.text.Normalizer

// The fixed lists the questions choose from, copied from the web app so both ask the same thing:
// plans (lib/plans.ts + SignupWizard's perks), US states (lib/i18n.ts), countries (lib/voice.ts),
// trades (lib/waitlist.ts), ways to get paid (lib/i18n.ts), due and reminder choices (lib/setup.ts).
// Plain Kotlin: nothing here draws anything.

/**
 * A plan someone can pick while signing up. Nobody starts on a free plan any more: every new
 * business gets 14 free days, and the plan picked here is what the Loro team switches on after.
 */
data class PlanOption(
  val id: String,
  val nameEs: String,
  val nameEn: String,
  val priceCents: Int,
  val perksEs: List<String>,
  val perksEn: List<String>,
  val popular: Boolean,
) {
  fun name(lang: Lang): String = if (lang == Lang.ES) nameEs else nameEn
  fun perks(lang: Lang): List<String> = if (lang == Lang.ES) perksEs else perksEn

  /** "$49" */
  val price: String get() = "\$" + (priceCents / 100)

  /** ", luego $49 al mes": what comes after the free days. */
  fun afterTrial(lang: Lang): String = Words(lang)(", luego $price al mes", ", then $price a month")

  /** "14 días gratis, luego $49 al mes" */
  fun offer(lang: Lang): String = trialWords(lang) + afterTrial(lang)

  companion object {
    /** How long every new business tries Loro for free. */
    const val TRIAL_DAYS = 14

    /** "14 días gratis": the part of the offer that matters today. */
    fun trialWords(lang: Lang): String = Words(lang)("$TRIAL_DAYS días gratis", "$TRIAL_DAYS days free")

    val invoicing = PlanOption(
      id = "invoicing", nameEs = "Loro Invoicing", nameEn = "Loro Invoicing", priceCents = 4_900,
      perksEs = listOf("Facturas y estimados sin límite", "Cobros en línea y recordatorios", "1 usuario"),
      perksEn = listOf("Unlimited invoices and estimates", "Online payments and reminders", "1 user"), popular = true,
    )
    val crm = PlanOption(
      id = "crm", nameEs = "Loro CRM", nameEn = "Loro CRM", priceCents = 25_000,
      perksEs = listOf("Todo lo de Invoicing", "Proyectos, órdenes de cambio y gastos", "Hasta 10 usuarios"),
      perksEn = listOf("Everything in Invoicing", "Projects, change orders and costs", "Up to 10 users"), popular = false,
    )

    /** In the order the web shows them. Invoicing is the one picked to begin with. */
    val all: List<PlanOption> = listOf(invoicing, crm)
    const val DEFAULT_ID = "invoicing"
    fun find(id: String): PlanOption? = all.firstOrNull { it.id == id }

    /** The line under the plans: no card now, and who switches the plan on. */
    fun trialNote(lang: Lang): String = Words(lang)(
      "Sin tarjeta. Al terminar la prueba, el equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app.",
      "No card needed. When the trial ends, the Loro team switches your plan on; card payments aren't in the app yet.",
    )
  }
}

/** One thing to choose from a list: a state, a country. */
data class Place(val code: String, val es: String, val en: String) {
  fun name(lang: Lang): String = if (lang == Lang.ES) es else en
}

object Places {
  /** The states an invoice can be written in (lib/i18n.ts US_STATES): 50, DC and Puerto Rico. */
  val states: List<Place> = listOf(
    "AL" to "Alabama", "AK" to "Alaska", "AZ" to "Arizona", "AR" to "Arkansas", "CA" to "California",
    "CO" to "Colorado", "CT" to "Connecticut", "DE" to "Delaware", "DC" to "District of Columbia",
    "FL" to "Florida", "GA" to "Georgia", "HI" to "Hawaii", "ID" to "Idaho", "IL" to "Illinois",
    "IN" to "Indiana", "IA" to "Iowa", "KS" to "Kansas", "KY" to "Kentucky", "LA" to "Louisiana",
    "ME" to "Maine", "MD" to "Maryland", "MA" to "Massachusetts", "MI" to "Michigan", "MN" to "Minnesota",
    "MS" to "Mississippi", "MO" to "Missouri", "MT" to "Montana", "NE" to "Nebraska", "NV" to "Nevada",
    "NH" to "New Hampshire", "NJ" to "New Jersey", "NM" to "New Mexico", "NY" to "New York",
    "NC" to "North Carolina", "ND" to "North Dakota", "OH" to "Ohio", "OK" to "Oklahoma", "OR" to "Oregon",
    "PA" to "Pennsylvania", "PR" to "Puerto Rico", "RI" to "Rhode Island", "SC" to "South Carolina",
    "SD" to "South Dakota", "TN" to "Tennessee", "TX" to "Texas", "UT" to "Utah", "VT" to "Vermont",
    "VA" to "Virginia", "WA" to "Washington", "WV" to "West Virginia", "WI" to "Wisconsin", "WY" to "Wyoming",
  ).map { Place(code = it.first, es = it.second, en = it.second) }

  /** The countries Loro has an accent for (lib/voice.ts COUNTRIES), in the web's order. */
  val countries: List<Place> = listOf(
    Place("US", "Estados Unidos", "United States"),
    Place("MX", "México", "Mexico"),
    Place("PR", "Puerto Rico", "Puerto Rico"),
    Place("DO", "República Dominicana", "Dominican Republic"),
    Place("CU", "Cuba", "Cuba"),
    Place("GT", "Guatemala", "Guatemala"),
    Place("SV", "El Salvador", "El Salvador"),
    Place("HN", "Honduras", "Honduras"),
    Place("NI", "Nicaragua", "Nicaragua"),
    Place("CO", "Colombia", "Colombia"),
    Place("VE", "Venezuela", "Venezuela"),
    Place("EC", "Ecuador", "Ecuador"),
    Place("PE", "Perú", "Peru"),
    Place("AR", "Argentina", "Argentina"),
  )

  fun state(code: String): Place? = states.firstOrNull { it.code == code }
  fun country(code: String): Place? = countries.firstOrNull { it.code == code }

  /** The places whose name or code matches what was typed, ignoring accents and capitals. */
  fun search(list: List<Place>, text: String, lang: Lang): List<Place> {
    val q = fold(text)
    if (q.isEmpty()) return list
    return list.filter { fold(it.name(lang)).contains(q) || fold(it.code) == q }
  }

  private val marks = Regex("\\p{M}+")

  /** Lowercase, trimmed, without accents: "  PERÚ " → "peru". */
  fun fold(s: String): String = Normalizer.normalize(s.trim(), Normalizer.Form.NFD).replace(marks, "").lowercase()
}

/** The kind of work a business does (lib/waitlist.ts TRADES). */
data class Trade(val id: String, val es: String, val en: String) {
  fun name(lang: Lang): String = if (lang == Lang.ES) es else en

  companion object {
    val all: List<Trade> = listOf(
      Trade("painting", "Pintura", "Painting"),
      Trade("remodeling", "Remodelación", "Remodeling"),
      Trade("roofing", "Techos", "Roofing"),
      Trade("landscaping", "Jardinería", "Landscaping"),
      Trade("cleaning", "Limpieza", "Cleaning"),
      Trade("plumbing", "Plomería", "Plumbing"),
      Trade("electrical", "Electricidad", "Electrical"),
      Trade("flooring", "Pisos", "Flooring"),
      Trade("drywall", "Drywall", "Drywall"),
      Trade("hvac", "Aire acondicionado", "HVAC"),
      Trade("concrete", "Concreto", "Concrete"),
      Trade("other", "Otro", "Other"),
    )

    fun known(id: String): Boolean = all.any { it.id == id }

    // A business can do several kinds of work. They are kept the way the server keeps them: the
    // trades' ids joined by commas ("painting,drywall"), in the order he picked them.

    /** The known trades in saved text. */
    fun list(saved: String): List<String> {
      val out = mutableListOf<String>()
      for (part in saved.split(",")) {
        val id = part.trim()
        if (known(id) && !out.contains(id)) out.add(id)
      }
      return out
    }

    /** Saved text with one trade switched on or off. */
    fun toggled(id: String, saved: String): String {
      val ids = list(saved).toMutableList()
      if (ids.contains(id)) ids.remove(id) else if (known(id)) ids.add(id)
      return ids.joinToString(",")
    }
  }
}

/** A way to get paid, in the order the web lists them. */
enum class PayKind(val raw: String) {
  CHECK("check"), ZELLE("zelle"), VENMO("venmo"), CASH("cash"), BANK("bank"), CARD("card"), OTHER("other");

  fun title(lang: Lang): String {
    val w = Words(lang)
    return when (this) {
      CHECK -> w("Cheque", "Check")
      ZELLE -> "Zelle"
      VENMO -> "Venmo"
      CASH -> w("Efectivo", "Cash")
      BANK -> w("Depósito, ACH o transferencia (wire)", "Deposit, ACH or wire transfer")
      CARD -> w("Tarjeta de crédito (enlace de pago)", "Credit card (payment link)")
      OTHER -> w("Otro", "Other")
    }
  }

  /** What the detail under it asks for. Cash has none. */
  fun detailLabel(lang: Lang): String? {
    val w = Words(lang)
    return when (this) {
      CHECK -> w("A nombre de", "Payable to")
      ZELLE -> w("Correo o teléfono de Zelle", "Zelle email or phone")
      VENMO -> w("Tu usuario de Venmo (@…)", "Your Venmo username (@…)")
      CASH -> null
      BANK -> w("Banco, número de ruta y de cuenta", "Bank, routing and account number")
      CARD -> w("Enlace de pago (Square, Stripe, etc.)", "Payment link (Square, Stripe, etc.)")
      OTHER -> w("Instrucciones", "Instructions")
    }
  }
}

object SetupChoices {
  /** Days until an invoice is due (lib/setup.ts DUE_CHOICES). */
  val due: List<Int> = listOf(0, 7, 15, 30)

  /** Days between reminders (lib/types.ts REMINDER_CHOICES). */
  val reminder: List<Int> = listOf(0, 3, 7, 14, 30)
  val legalEntities: List<String> = listOf("llc", "corp", "sole", "none")

  fun dueLabel(n: Int, lang: Lang): String {
    val w = Words(lang)
    return if (n == 0) w("Al recibirla", "On receipt") else w("$n días", "$n days")
  }

  fun reminderLabel(n: Int, lang: Lang): String {
    val w = Words(lang)
    return if (n == 0) w("No recordar", "Don't remind") else w("Cada $n días", "Every $n days")
  }

  fun legalLabel(id: String, lang: Lang): String {
    val w = Words(lang)
    return when (id) {
      "llc" -> w("Sí, es una LLC", "Yes, it's an LLC")
      "corp" -> w("Sí, es una corporación (Inc.)", "Yes, it's a corporation (Inc.)")
      "sole" -> w("A mi nombre (sole proprietor)", "In my own name (sole proprietor)")
      else -> w("Todavía no", "Not yet")
    }
  }
}

object OnboardingLinks {
  /**
   * The waiting list on Loro's public site (lib/auth-text.ts SITE_URL + "/#lista"), where the web's
   * "invite only" screen sends people.
   */
  const val WAITLIST = "https://loro-ai.vercel.app/#lista"
}
