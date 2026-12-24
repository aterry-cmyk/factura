package com.loroai.app.data

// What the server's error codes mean, in the person's language (lib/auth-text.ts, lib/plans.ts).

/** A sentence for any failed call. Never the raw error. */
fun Words.error(error: Throwable): String {
  val e = error as? ApiError ?: return generic
  if (e.code == "invalid" && e.errors.isNotEmpty()) return fieldError(e.errors.first())
  return message(e.code)
}

val Words.generic: String get() = this("Algo falló de nuestro lado. Intenta otra vez en un momento.", "Something failed on our side. Try again in a moment.")

fun Words.message(code: String): String = when (code) {
  "offline" -> this("No hay conexión. Revisa tu internet e intenta otra vez.", "No connection. Check your internet and try again.")
  "wrong_login" -> this("El email o la contraseña no coinciden.", "That email and password don't match.")
  "too_many" -> this("Demasiados intentos. Espera 15 minutos y vuelve a intentar.", "Too many tries. Wait 15 minutes and try again.")
  "invalid_email" -> this("Revisa el email: parece que le falta algo.", "Check the email: something seems to be missing.")
  "password_short" -> this("La contraseña necesita al menos 8 caracteres.", "The password needs at least 8 characters.")
  "password_weak" -> this("Usa letras y números en la contraseña.", "Use letters and numbers in the password.")
  "password_long" -> this("La contraseña es demasiado larga.", "That password is too long.")
  "name_missing" -> this("Escribe tu nombre.", "Type your name.")
  "email_taken" -> this("Ya existe una cuenta con ese email. Entra con tu contraseña.", "There's already an account with that email. Sign in with your password.")
  "invite_needed" -> this("Necesitas una invitación para crear tu cuenta.", "You need an invitation to create an account.")
  "wrong_password" -> this("La contraseña no es correcta.", "That password isn't right.")
  "birthday_invalid" -> this("Revisa la fecha de tu cumpleaños.", "Check your birthday.")
  "phone_invalid" -> this("Escribe tu celular de 10 dígitos.", "Enter your 10-digit cell number.")
  "company_missing" -> this("Escribe el nombre de tu negocio.", "Enter your business name.")
  "plan_invalid" -> this("Escoge un plan.", "Choose a plan.")
  "email_setup" -> this("El correo todavía no está conectado.", "Email isn't connected yet.")
  // Signing in with a phone code
  "wait" -> this("Acabamos de mandarte un código. Espera unos segundos para pedir otro.", "We just sent you a code. Wait a few seconds before asking for another.")
  "sms_setup" -> this("Los mensajes de texto todavía no están conectados. Entra con tu correo.", "Text messages aren't connected yet. Sign in with your email.")
  "sms_failed" -> this("No pudimos mandar el mensaje a ese número. Revísalo e intenta otra vez.", "We couldn't text that number. Check it and try again.")
  "code_failed" -> this("No pudimos crear tu código. Intenta otra vez.", "We couldn't make your code. Try again.")
  "code_wrong" -> this("Ese código no es. Revísalo e intenta otra vez.", "That isn't the code. Check it and try again.")
  "code_expired" -> this("Ese código ya venció. Pide uno nuevo.", "That code has expired. Ask for a new one.")
  "proof_expired" -> this("Pasó mucho tiempo. Confirma tu celular otra vez.", "Too much time went by. Confirm your cell number again.")
  "phone_taken" -> this("Ya existe una cuenta con ese celular. Entra con tu teléfono.", "There's already an account with that cell number. Sign in with your phone.")
  "demo" -> this("Eso no está disponible en la demostración.", "That isn't available in the demo.")
  // Plan limits
  "suspended" -> this("Tu cuenta está pausada. Puedes ver y descargar tus facturas, pero no crear nuevas.", "Your account is paused. You can see and download your invoices, but not make new ones.")
  "trial_over" -> this("Tu prueba gratis terminó. Para seguir creando facturas, escríbenos desde Más → Soporte y activamos tu plan.", "Your free trial ended. To keep making invoices, write to us from More → Support and we'll switch your plan on.")
  "limit_documents" -> this("Llegaste al límite de facturas de tu plan este mes. Mira tu uso en Mi cuenta.", "You've reached your plan's invoice limit this month. See your use in My account.")
  "limit_ai" -> this("Llegaste al límite de pedidos al asistente de tu plan este mes. Puedes escribir la factura a mano.", "You've reached your plan's assistant limit this month. You can still type the invoice yourself.")
  "demo_ai" -> this("En la demo, el asistente tiene un límite diario y ya se usó.", "In the demo, the assistant has a daily limit and it's been used up.")
  // Loro
  "ai_setup" -> this("Loro no está conectado todavía (falta la clave de IA).", "Loro isn't connected yet (the AI key is missing).")
  "ai_key" -> this("La clave de IA de Loro fue rechazada por el proveedor.", "Loro's AI key was rejected by the provider.")
  "not_understood" -> this("No entendí los conceptos. Dilo otra vez con cada cosa y su precio, o escríbelos tú.", "I couldn't make out the items. Say it again with each thing and its price, or type them yourself.")
  "nothing_heard" -> this("No te escuché. Toca a Loro y dímelo otra vez.", "I didn't hear you. Tap Loro and say it again.")
  "loro_failed" -> this("Loro no pudo responder. Intenta de nuevo.", "Loro couldn't answer. Try again.")
  // Support
  "message_missing" -> this("Escribe un poco más: por lo menos 5 letras.", "Write a little more: at least 5 characters.")
  "message_long" -> this("El mensaje es muy largo. Hazlo más corto (máximo 2000 letras).", "That message is too long. Make it shorter (2,000 characters at most).")
  // Sending
  "no_recipient" -> this("A este cliente le falta el correo o el celular.", "This client is missing an email or cell number.")
  "no_consent" -> this("Este cliente todavía no aceptó recibir mensajes por WhatsApp.", "This client hasn't agreed to WhatsApp messages yet.")
  "closed" -> this("Esta ya está pagada o anulada.", "This one is already paid or void.")
  "setup" -> this("Ese envío todavía no está conectado.", "That way of sending isn't connected yet.")
  "not_allowed", "not_draft" -> this("Eso ya no se puede hacer con este documento.", "That can't be done with this document any more.")
  "owner_only" -> this("Solo el dueño del negocio puede hacer eso.", "Only the business owner can do that.")
  "too_big" -> this("Ese archivo es demasiado grande (máximo 1 MB).", "That file is too big (1 MB at most).")
  "bad_type" -> this("Usa una imagen PNG o JPG.", "Use a PNG or JPG image.")
  else -> generic
}

private val confirmPrice = Regex("""^Confirm the suggested price for "(.+)"\.$""")

/** "field: English message" from a 400, put into words. Spanish for the common ones; the rest as sent. */
fun Words.fieldError(raw: String): String {
  val i = raw.indexOf(": ")
  val text = if (i >= 0) raw.substring(i + 2) else raw
  if (!es) return text
  when (text) {
    "The customer needs a name." -> return "Falta el nombre del cliente."
    "Add at least one item." -> return "Agrega por lo menos un concepto."
    "Choose at least one way to get paid." -> return "Escoge por lo menos una forma de pago."
    "The business needs a name." -> return "Falta el nombre de tu negocio."
    "Fill in the payment instructions." -> return "Escribe las instrucciones de pago."
  }
  confirmPrice.find(text)?.let { return "Confirma el precio sugerido de «${it.groupValues[1]}»." }
  return text
}
