import Foundation

// What the server's error codes mean, in the person's language (lib/auth-text.ts, lib/plans.ts).

public extension Words {
  /// A sentence for any failed call. Never the raw error.
  func error(_ error: Error) -> String {
    guard let e = error as? APIError else { return generic }
    if e.code == "invalid", let first = e.errors.first { return fieldError(first) }
    return message(for: e.code)
  }

  /// The server's "wait" with its seconds: "Espera 23 segundos para pedir otro código."
  func waitForCode(_ seconds: Int) -> String {
    let n = max(1, seconds)
    return self(n == 1 ? "Espera 1 segundo para pedir otro código." : "Espera \(n) segundos para pedir otro código.", n == 1 ? "Wait 1 second to ask for another code." : "Wait \(n) seconds to ask for another code.")
  }

  /// A screen asked a server that doesn't have that yet (it answered 404 or 501).
  var notYet: String { self("Todavía no está disponible. Actualiza Loro en unos días.", "Not available yet. Update Loro in a few days.") }

  var generic: String { self("Algo falló de nuestro lado. Intenta otra vez en un momento.", "Something failed on our side. Try again in a moment.") }

  func message(for code: String) -> String {
    switch code {
    case "offline": self("No hay conexión. Revisa tu internet e intenta otra vez.", "No connection. Check your internet and try again.")
    case "wrong_login": self("El email o la contraseña no coinciden.", "That email and password don't match.")
    case "too_many": self("Demasiados intentos. Espera 15 minutos y vuelve a intentar.", "Too many tries. Wait 15 minutes and try again.")
    case "invalid_email": self("Revisa el email: parece que le falta algo.", "Check the email: something seems to be missing.")
    case "password_short": self("La contraseña necesita al menos 8 caracteres.", "The password needs at least 8 characters.")
    case "password_weak": self("Usa letras y números en la contraseña.", "Use letters and numbers in the password.")
    case "password_long": self("La contraseña es demasiado larga.", "That password is too long.")
    case "name_missing": self("Escribe tu nombre.", "Type your name.")
    case "email_taken": self("Ya existe una cuenta con ese email. Entra con tu contraseña.", "There's already an account with that email. Sign in with your password.")
    case "invite_needed": self("Necesitas una invitación para crear tu cuenta.", "You need an invitation to create an account.")
    case "wrong_password": self("La contraseña no es correcta.", "That password isn't right.")
    case "birthday_invalid": self("Revisa la fecha de tu cumpleaños.", "Check your birthday.")
    case "phone_invalid": self("Escribe tu celular de 10 dígitos.", "Enter your 10-digit cell number.")
    case "company_missing": self("Escribe el nombre de tu negocio.", "Enter your business name.")
    case "plan_invalid": self("Escoge un plan.", "Choose a plan.")
    // The phone and Apple doors
    case "wait": self("Acabamos de mandarte un código. Espera un momento antes de pedir otro.", "We just sent you a code. Wait a moment before asking for another.")
    case "too_many_codes": self("Demasiados intentos con este número. Espera una hora, o entra con tu correo.", "Too many tries with this number. Wait an hour, or sign in with your email.")
    case "sms_setup": self("Los mensajes de texto todavía no están conectados. Entra con tu correo.", "Text messages aren't connected yet. Sign in with your email.")
    case "sms_failed": self("No pudimos mandar el mensaje. Revisa el número e intenta otra vez.", "We couldn't send the text. Check the number and try again.")
    case "demo": self("En la demo no se mandan códigos. Entra con tu correo.", "The demo doesn't send codes. Sign in with your email.")
    case "code_wrong": self("Ese código no es. Revísalo e intenta otra vez.", "That code isn't right. Check it and try again.")
    case "code_expired": self("Ese código ya no sirve. Pide uno nuevo.", "That code no longer works. Ask for a new one.")
    case "apple_invalid", "apple_expired": self("No pudimos confirmar tu cuenta de Apple. Intenta otra vez.", "We couldn't confirm your Apple account. Try again.")
    case "apple_unavailable": self("Apple no responde ahora. Intenta en un momento, o sigue con tu teléfono.", "Apple isn't answering right now. Try in a moment, or continue with your phone.")
    case "phone_taken": self("Ya hay una cuenta con este número. Vuelve al inicio y entra con tu teléfono.", "There's already an account with this number. Go back to the start and sign in with your phone.")
    case "apple_taken": self("Ya hay una cuenta con este Apple. Vuelve al inicio y entra con Apple.", "There's already an account with this Apple account. Go back to the start and sign in with Apple.")
    case "proof_expired": self("Pasó mucho tiempo. Vuelve al inicio y confirma otra vez; tus respuestas no se mandaron.", "Too much time went by. Go back to the start and confirm again; your answers weren't sent.")
    case "email_setup": self("El correo todavía no está conectado.", "Email isn't connected yet.")
    // Plan limits
    case "suspended": self("Tu cuenta está pausada. Puedes ver y descargar tus facturas, pero no crear nuevas.", "Your account is paused. You can see and download your invoices, but not make new ones.")
    // Card payments aren't in the app yet: the team switches the plan on, so the way forward is to
    // write to them. The server's own words (lib/plans.ts).
    case "trial_over": self("Tu prueba gratis de 14 días terminó. Para seguir creando facturas, escríbenos desde Más → Soporte y activamos tu plan (Loro Invoicing o Loro CRM).", "Your 14-day free trial ended. To keep making invoices, write to us from More → Support and we'll switch your plan on (Loro Invoicing or Loro CRM).")
    case "limit_documents": self("Llegaste al límite de facturas de tu plan este mes. Mira tu uso en Mi cuenta.", "You've reached your plan's invoice limit this month. See your use in My account.")
    case "limit_ai": self("Llegaste al límite de pedidos al asistente de tu plan este mes. Puedes escribir la factura a mano.", "You've reached your plan's assistant limit this month. You can still type the invoice yourself.")
    case "demo_ai": self("En la demo, el asistente tiene un límite diario y ya se usó.", "In the demo, the assistant has a daily limit and it's been used up.")
    // Loro
    case "ai_setup": self("Loro no está conectado todavía (falta la clave de IA).", "Loro isn't connected yet (the AI key is missing).")
    case "ai_key": self("La clave de IA de Loro fue rechazada por el proveedor.", "Loro's AI key was rejected by the provider.")
    case "not_understood": self("No entendí los conceptos. Dilo otra vez con cada cosa y su precio, o escríbelos tú.", "I couldn't make out the items. Say it again with each thing and its price, or type them yourself.")
    case "nothing_heard": self("No te escuché. Toca a Loro y dímelo otra vez.", "I didn't hear you. Tap Loro and say it again.")
    case "loro_failed": self("Loro no pudo responder. Intenta de nuevo.", "Loro couldn't answer. Try again.")
    // Sending
    case "no_recipient": self("A este cliente le falta el correo o el celular.", "This client is missing an email or cell number.")
    case "no_consent": self("Este cliente todavía no aceptó recibir mensajes por WhatsApp.", "This client hasn't agreed to WhatsApp messages yet.")
    case "closed": self("Esta ya está pagada o anulada.", "This one is already paid or void.")
    case "setup": self("Ese envío todavía no está conectado.", "That way of sending isn't connected yet.")
    case "not_allowed", "not_draft": self("Eso ya no se puede hacer con este documento.", "That can't be done with this document any more.")
    case "owner_only": self("Solo el dueño del negocio puede hacer eso.", "Only the business owner can do that.")
    case "too_big": self("Ese archivo es demasiado grande (máximo 1 MB).", "That file is too big (1 MB at most).")
    case "bad_type": self("Usa una imagen PNG o JPG.", "Use a PNG or JPG image.")
    default: generic
    }
  }

  /// "field: English message" from a 400, put into words. Spanish for the common ones; the rest as sent.
  func fieldError(_ raw: String) -> String {
    let text = raw.range(of: ": ").map { String(raw[$0.upperBound...]) } ?? raw
    guard es else { return text }
    let table: [(String, String)] = [
      ("The customer needs a name.", "Falta el nombre del cliente."),
      ("Add at least one item.", "Agrega por lo menos un concepto."),
      ("Choose at least one way to get paid.", "Escoge por lo menos una forma de pago."),
      ("The business needs a name.", "Falta el nombre de tu negocio."),
      ("Fill in the payment instructions.", "Escribe las instrucciones de pago."),
    ]
    if let hit = table.first(where: { $0.0 == text }) { return hit.1 }
    if let r = text.range(of: #"^Confirm the suggested price for "(.+)"\.$"#, options: .regularExpression) {
      let inner = text[r].dropFirst("Confirm the suggested price for \"".count).dropLast(2)
      return "Confirma el precio sugerido de «\(inner)»."
    }
    return text
  }
}
