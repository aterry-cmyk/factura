package com.loroai.app.docs

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException

// The few things a document's page asks of the phone itself: open a link, hand a link to another
// app, keep a PDF where another app can read it and open it. Called from composables only (the
// models never touch Android). Each says whether it worked, so the screen can say so when it didn't.

internal object DocsIntents {
  /** Opens a link in whatever app takes it (the browser, WhatsApp). False when nothing can. */
  fun openLink(context: Context, url: String): Boolean {
    if (url.isBlank()) return false
    return try {
      context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: ActivityNotFoundException) {
      false
    }
  }

  /** Shows an address in the phone's maps app; Google Maps in the browser when there is none. */
  fun openMap(context: Context, address: String): Boolean {
    if (address.isBlank()) return false
    return openLink(context, PaperLogic.mapGeo(address)) || openLink(context, PaperLogic.mapWeb(address))
  }

  /** The phone's own "share" sheet with a piece of text (the client's link). */
  fun shareText(context: Context, text: String, title: String): Boolean {
    if (text.isBlank()) return false
    val send = Intent(Intent.ACTION_SEND)
    send.type = "text/plain"
    send.putExtra(Intent.EXTRA_TEXT, text)
    return try {
      context.startActivity(Intent.createChooser(send, title).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: ActivityNotFoundException) {
      false
    }
  }

  /**
   * Writes a file into the cache's "shared" folder: the one place the manifest's FileProvider lets
   * other apps read from (res/xml/file_paths.xml). Do this off the main thread.
   */
  @Throws(IOException::class)
  fun writeShared(context: Context, name: String, bytes: ByteArray): File {
    val folder = File(context.cacheDir, "shared")
    if (!folder.exists() && !folder.mkdirs()) throw IOException("could not create the shared folder")
    val file = File(folder, name)
    file.writeBytes(bytes)
    return file
  }

  /**
   * Shows a PDF saved with [writeShared] in the phone's PDF viewer; when no app shows PDFs, offers
   * it to whatever can take the file (WhatsApp, Gmail, Drive). False when neither is possible.
   */
  fun openPdf(context: Context, file: File, title: String): Boolean {
    val uri: Uri = try {
      FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
    } catch (_: IllegalArgumentException) {
      return false
    }
    val view = Intent(Intent.ACTION_VIEW)
    view.setDataAndType(uri, "application/pdf")
    view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(view)
      return true
    } catch (_: ActivityNotFoundException) {
      // No PDF viewer: share it instead.
    }
    val send = Intent(Intent.ACTION_SEND)
    send.type = "application/pdf"
    send.putExtra(Intent.EXTRA_STREAM, uri)
    // The chooser passes the permission to read on to the app that is picked.
    send.clipData = ClipData.newRawUri(file.name, uri)
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    val chooser = Intent.createChooser(send, title)
    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    return try {
      context.startActivity(chooser)
      true
    } catch (_: ActivityNotFoundException) {
      false
    }
  }
}
