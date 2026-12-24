package com.loroai.app.root

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** A web path from a notification or a link, as a place in the app. */
sealed class AppLink {
  data class Document(val id: String) : AppLink()
  data object Documents : AppLink()
  data class Web(val path: String) : AppLink()

  companion object {
    fun of(path: String): AppLink {
      val clean = path.substringBefore("?")
      val parts = clean.split("/").filter { it.isNotEmpty() }
      return when {
        parts.size == 2 && parts[0] == "documents" && parts[1].length >= 8 -> Document(parts[1])
        parts == listOf("documents") -> Documents
        else -> Web(if (clean.startsWith("/")) clean else "/$clean")
      }
    }

    /** The app path inside a `loroai://open/<path>` link ("/documents/<id>"), or null for any other link. */
    fun pathOf(scheme: String?, host: String?, path: String?): String? {
      if (scheme != "loroai" || host != "open") return null
      val p = path.orEmpty()
      return if (p.isEmpty()) "/" else p
    }
  }
}

/**
 * Where a tapped link wants the app to go. The activity sets `openPath`; the signed-in screen
 * opens it and clears it.
 */
object LinkCenter {
  var openPath by mutableStateOf<String?>(null)
}
