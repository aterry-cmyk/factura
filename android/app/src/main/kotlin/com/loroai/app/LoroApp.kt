package com.loroai.app

import android.app.Application
import android.os.Build
import com.loroai.app.data.AppModel
import com.loroai.app.data.DevicePrefs
import com.loroai.app.data.DeviceSessionStore
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroApi

/** Holds the one `AppModel` for as long as the app is alive (screens come and go; this stays). */
class LoroApp : Application() {
  val prefs by lazy { DevicePrefs(this) }

  val model: AppModel by lazy {
    val device = if (currentLanguage().startsWith("en")) Lang.EN else Lang.ES
    AppModel(service = LoroApi(base = BuildConfig.LORO_BASE, store = DeviceSessionStore(this)), prefs = prefs, deviceLang = device)
  }

  private fun currentLanguage(): String =
    if (Build.VERSION.SDK_INT >= 24) resources.configuration.locales.get(0).language else "es"
}
