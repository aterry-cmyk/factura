package com.loroai.app.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Words
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Card
import com.loroai.app.kit.CardTone
import com.loroai.app.kit.FieldKind
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.rememberHaptics
import kotlinx.coroutines.launch

// Coming back: email and password, with the way to a new password and to a new account.

/**
 * `onSignedIn` runs once the server has accepted the password: the caller refreshes the app
 * (`app.refresh()`). `onForgot` gets the email typed so far. With a `link` (he got here from a
 * phone code), the same sign-in also connects that number.
 */
@Composable
fun SignInView(
  service: LoroService,
  lang: Lang,
  onSignedIn: () -> Unit,
  onForgot: (String) -> Unit,
  onCreateAccount: () -> Unit,
  onBack: () -> Unit,
  link: PhoneLink? = null,
  email: String = "",
  errorCode: String? = null,
) {
  val w = Words(lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  var address by remember { mutableStateOf(email) }
  var password by remember { mutableStateOf("") }
  var error by remember { mutableStateOf(errorCode) }
  var busy by remember { mutableStateOf(false) }
  val ready = address.trim().isNotEmpty() && password.isNotEmpty()
  val mood = if (busy) LoroMood.Thinking else if (error != null) LoroMood.Sorry else LoroMood.Attentive
  val signIn: () -> Unit = {
    if (ready && !busy) {
      busy = true
      error = null
      scope.launch {
        try {
          // With a proved number the same sign-in also connects it; without one, nothing changes.
          service.login(address, password, link?.proof)
          busy = false
          haptics.success()
          onSignedIn()
        } catch (e: ApiError) {
          busy = false
          // 500 login_failed and anything unknown read as "something failed on our side".
          error = e.code
          haptics.error()
        }
      }
    }
  }
  BackHandler(enabled = !busy, onBack = onBack)
  Screen {
    Column(Modifier.fillMaxSize()) {
      PlainBackBar(w("Atrás", "Back"), onBack)
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(rememberScrollState())
          .padding(horizontal = Space.screen)
          .padding(top = Space.xs, bottom = Space.xl),
        verticalArrangement = Arrangement.spacedBy(Space.lg),
      ) {
        if (link != null) {
          // The sentence is the reason he's on this screen, so it stays on a short phone too.
          AuthHeader(mood, w("¡Hola de nuevo!", "Welcome back!"), link.sentence(w), keepsText = true)
        } else {
          AuthHeader(mood, w("¡Hola de nuevo!", "Welcome back!"), w("Entra para hacer tus facturas con la voz.", "Sign in to make your invoices by voice."), keepsText = false)
        }
        Column(verticalArrangement = Arrangement.spacedBy(Space.md)) {
          LoroField(
            w("Tu email", "Your email"), address,
            onValueChange = {
              address = it
              error = null
            },
            placeholder = w("tu@correo.com", "you@email.com"), kind = FieldKind.Email,
          )
          LoroField(
            w("Contraseña", "Password"), password,
            onValueChange = {
              password = it
              error = null
            },
            kind = FieldKind.Password, onSubmit = signIn,
          )
          // Right under the fields, so it's in view on the shortest phone too.
          val code = error
          if (code != null) ErrorNote(DoorWords.message(code, w))
        }
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
          LoroButton(
            w("¿Olvidaste tu contraseña?", "Forgot your password?"), onClick = { onForgot(address.trim()) },
            kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false,
          )
          // Someone connecting a number already has an account: no "create one" here.
          if (link == null) {
            // Side by side when there's room, one over the other when there isn't.
            Flow {
              LoroText(w("¿Todavía no tienes cuenta?", "Don't have an account yet?"), TypeStyle.Support, Palette.muted)
              LoroButton(w("Crear cuenta", "Create account"), onClick = onCreateAccount, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
            }
          }
        }
      }
      BottomActions {
        LoroButton(if (busy) w("Entrando…", "Signing in…") else w("Entrar", "Sign in"), onClick = signIn, busy = busy, enabled = ready)
      }
    }
  }
}

// MARK: Forgot password

/** `email` starts with what was typed on the sign-in screen. `onBack` returns there. */
@Composable
fun ForgotPasswordView(
  service: LoroService,
  lang: Lang,
  onBack: () -> Unit,
  email: String = "",
  sent: Boolean = false,
  errorCode: String? = null,
) {
  val w = Words(lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  var address by remember { mutableStateOf(email) }
  var done by remember { mutableStateOf(sent) }
  var error by remember { mutableStateOf(errorCode) }
  var busy by remember { mutableStateOf(false) }
  val fieldError = if (error == "invalid_email") DoorWords.message("invalid_email", w) else null
  val note = error?.let { if (it == "invalid_email") null else DoorWords.message(it, w) }
  val mood = if (busy) LoroMood.Thinking else if (done) LoroMood.Excited else if (error != null) LoroMood.Sorry else LoroMood.Curious
  val send: () -> Unit = {
    val to = address.trim()
    if (to.isNotEmpty() && !busy && !done) {
      if (!Signup.emailLooksRight(to)) {
        error = "invalid_email"
        haptics.warning()
      } else {
        busy = true
        error = null
        scope.launch {
          try {
            service.forgot(to, lang)
            busy = false
            done = true
            haptics.success()
          } catch (e: ApiError) {
            busy = false
            error = e.code
            haptics.error()
          }
        }
      }
    }
  }
  BackHandler(enabled = !busy, onBack = onBack)
  Screen {
    Column(Modifier.fillMaxSize()) {
      PlainBackBar(w("Atrás", "Back"), onBack)
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(rememberScrollState())
          .padding(horizontal = Space.screen)
          .padding(top = Space.xs, bottom = Space.xl),
        verticalArrangement = Arrangement.spacedBy(Space.lg),
      ) {
        AuthHeader(
          mood,
          w("¿Olvidaste tu contraseña?", "Forgot your password?"),
          if (done) {
            w("Listo. Si ese email tiene cuenta en Loro, te llegó un enlace. Revisa también el correo no deseado. Dura 48 horas.", "Done. If that email has a Loro account, a link is on its way. Check your spam folder too. It lasts 48 hours.")
          } else {
            w("Escribe el email con el que entras y te mandamos un enlace para poner una contraseña nueva.", "Type the email you sign in with and we'll send you a link to set a new password.")
          },
          style = TypeStyle.Title,
        )
        if (done) {
          Appear {
            Card(tone = CardTone.Soft) {
              Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                LoroGlyph(LoroIcon.Email, tint = Palette.green)
                LoroText(address.trim(), TypeStyle.BodyStrong, modifier = Modifier.weight(1f), maxLines = 1, shrink = true)
              }
            }
          }
        } else {
          LoroField(
            w("Tu email", "Your email"), address,
            onValueChange = {
              address = it
              error = null
            },
            placeholder = w("tu@correo.com", "you@email.com"), kind = FieldKind.Email, error = fieldError, onSubmit = send,
          )
          if (note != null) ErrorNote(note)
        }
      }
      BottomActions {
        if (done) {
          LoroButton(w("Volver a entrar", "Back to sign in"), onClick = onBack)
        } else {
          LoroButton(
            if (busy) w("Enviando…", "Sending…") else w("Mandarme el enlace", "Send me the link"),
            onClick = send, busy = busy, enabled = address.trim().isNotEmpty(),
          )
        }
      }
    }
  }
}
