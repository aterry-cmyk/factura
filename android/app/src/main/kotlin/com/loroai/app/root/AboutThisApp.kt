package com.loroai.app.root

import android.os.Build
import com.loroai.app.BuildConfig
import com.loroai.app.docs.SupportLogic

/** What this install says about itself when he writes to support: which build, on which phone. */
object AboutThisApp {
  /** "2.0 (2017)" */
  fun version(): String = SupportLogic.appVersion(BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE.toLong())

  /** "Google Pixel 7 · Android 15" */
  fun device(): String = SupportLogic.device(Build.MANUFACTURER, Build.MODEL, Build.VERSION.RELEASE)
}
