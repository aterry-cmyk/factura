package com.loroai.app.docs

import com.loroai.app.data.*

// What the "Más" tab lists, as data (no screen here, so it can be checked): owners see the team
// and payments, admins see Admin. Most rows open one of Loro's web pages inside the app; the paths
// are the web app's own.

/** The paths "Más" hands to `onOpenWeb` that are not web pages: the app's root shows its own screen for them. */
object MorePaths {
  /** "Mis precios": show `MyPricesView` instead of opening a page. */
  const val pricesPath = "app:prices"

  /** "Soporte": show `SupportView`, where he writes to the Loro team. */
  const val supportPath = "app:support"

  /** "La historia de Loro": play the opening story. Not on Android yet, so no row sends it. */
  const val storyPath = "app:story"
}

object MoreRows {
  enum class Key { CLIENTS, ESTIMATOR, PRICES, MATERIALS, TEAM, PAYMENTS, WHATSAPP, SETTINGS, VOICE, ACCOUNT, LANGUAGE, ADMIN, SUPPORT, HELP, TERMS, PRIVACY }

  /** The colour of a row's icon tile. */
  enum class Tint { SUN, GREEN, NEUTRAL, BAD }

  data class Row(
    val key: Key,
    val tint: Tint,
    val title: String,
    val detail: String,
    /** The web page this row opens (or one of [MorePaths]); null for rows the app handles itself. */
    val path: String? = null,
    val count: Int? = null,
    /** The line under the title says this is switched on: it shows in green. */
    val on: Boolean = false,
  )

  data class Group(val id: String, val title: String, val rows: List<Row>)

  fun groups(me: Me, w: Words): List<Group> {
    val s = me.settings
    val money = mutableListOf<Row>()
    if (me.isOwner) {
      money.add(Row(Key.TEAM, Tint.NEUTRAL, w("Equipo", "Team"), w("Tu gente en Loro", "Your people in Loro"), path = "/settings/team"))
      money.add(
        Row(
          Key.PAYMENTS, Tint.GREEN, w("Cobros en línea", "Online payments"),
          if (s.stripeReady) w("Conectado", "Connected") else w("Sin conectar", "Not set up"),
          path = "/settings#pagos", on = s.stripeReady,
        ),
      )
    }
    val whatsapp = Row(
      Key.WHATSAPP, Tint.GREEN, "WhatsApp",
      if (me.counts.whatsappLinked) w("Conectado", "Connected") else w("Sin conectar", "Not set up"),
      path = "/settings#whatsapp", on = me.counts.whatsappLinked,
    )
    // A team member has no team or payments to manage: WhatsApp joins "Tu cuenta" instead.
    if (me.isOwner) money.add(whatsapp)

    val voice = if (s.voiceOn) {
      if (s.voiceGender == "male") w("Voz de hombre", "Man's voice") else w("Voz de mujer", "Woman's voice")
    } else {
      w("Apagada", "Off")
    }
    val account = mutableListOf(
      Row(Key.SETTINGS, Tint.NEUTRAL, w("Ajustes del negocio", "Business settings"), w("Logo, impuestos y pagos", "Logo, taxes and payments"), path = "/settings"),
      Row(Key.VOICE, Tint.SUN, w("Voz de Loro", "Loro's voice"), voice, path = "/settings#voice"),
      Row(Key.ACCOUNT, Tint.NEUTRAL, w("Mi cuenta", "My account"), w("Contraseña, plan y uso", "Password, plan and use"), path = "/account"),
      Row(Key.LANGUAGE, Tint.NEUTRAL, w("Idioma", "Language"), ""),
    )
    if (!me.isOwner) account.add(0, whatsapp)
    if (me.user.isAdmin) {
      account.add(Row(Key.ADMIN, Tint.BAD, "Admin", w("Cuentas de Loro", "Loro accounts"), path = "/admin"))
    }

    val groups = listOf(
      Group(
        "work", "",
        listOf(
          Row(Key.CLIENTS, Tint.SUN, w("Clientes", "Clients"), w("Lo que te deben", "What they owe you"), count = me.counts.clients),
          Row(Key.ESTIMATOR, Tint.SUN, w("Estimador", "Estimator"), w("Con fotos", "With photos"), path = "/estimator"),
          // His own price list is a screen of the app (`MorePaths.pricesPath` isn't a web page); what
          // materials cost is still the web page.
          Row(Key.PRICES, Tint.GREEN, w("Mis precios", "My prices"), w("Lo que cobras", "What you charge"), path = MorePaths.pricesPath, count = me.counts.prices),
          Row(Key.MATERIALS, Tint.NEUTRAL, w("Precios de materiales", "Material prices"), w("Lo que cuestan", "What they cost"), path = "/prices"),
        ),
      ),
      Group("money", w("Equipo y cobros", "Team and payments"), money),
      Group("account", w("Tu cuenta", "Your account"), account),
      Group(
        "help", w("Ayuda", "Help"),
        listOf(
          // Writing to the Loro team is a screen of the app (`MorePaths.supportPath` isn't a web page).
          // The page of common questions keeps its own row, under a name that doesn't also say "soporte".
          Row(Key.SUPPORT, Tint.SUN, w("Soporte", "Support"), w("Escríbele al equipo de Loro", "Write to the Loro team"), path = MorePaths.supportPath),
          Row(
            Key.HELP, Tint.NEUTRAL, w("Preguntas frecuentes", "Common questions"), w("Respuestas rápidas", "Quick answers"),
            path = if (w.es) "/support" else "/support?lang=en",
          ),
          Row(Key.TERMS, Tint.NEUTRAL, w("Términos de servicio", "Terms of service"), "", path = if (w.es) "/terms" else "/terms?lang=en"),
          Row(Key.PRIVACY, Tint.NEUTRAL, w("Política de privacidad", "Privacy policy"), "", path = if (w.es) "/privacy" else "/privacy?lang=en"),
          // The iPhone app also has "La historia de Loro" here (`MorePaths.storyPath`); the opening
          // story isn't on Android yet, so the row is left out rather than leading nowhere.
        ),
      ),
    )
    return groups.filter { it.rows.isNotEmpty() }
  }
}

/** The bar's title for a web path the app links to, in words (the iPhone app's `WebScreen.title(for:_:)`). */
object WebTitles {
  fun title(path: String, w: Words): String {
    val cut = path.indexOfFirst { it == '?' || it == '#' }
    val plain = if (cut >= 0) path.substring(0, cut) else path
    if (path.startsWith("/settings#pagos")) return w("Cobros en línea", "Online payments")
    if (path.startsWith("/settings#whatsapp")) return "WhatsApp"
    if (path.startsWith("/settings#voice")) return w("Voz de Loro", "Loro's voice")
    return when (plain) {
      "/settings" -> w("Ajustes del negocio", "Business settings")
      "/settings/team" -> w("Equipo", "Team")
      "/account" -> w("Mi cuenta", "My account")
      "/estimator" -> w("Estimador", "Estimator")
      "/prices" -> w("Precios de materiales", "Material prices")
      "/admin" -> "Admin"
      "/support" -> w("Preguntas frecuentes", "Common questions")
      "/terms" -> w("Términos de servicio", "Terms of service")
      "/privacy" -> w("Política de privacidad", "Privacy policy")
      "/projects/new" -> w("Nuevo proyecto", "New project")
      else ->
        if (plain.startsWith("/clients/")) w("Cliente", "Client")
        else if (plain.startsWith("/projects/")) w("Proyecto", "Project")
        else "Loro"
    }
  }
}
