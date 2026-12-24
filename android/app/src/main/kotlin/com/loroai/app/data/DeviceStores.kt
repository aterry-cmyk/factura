package com.loroai.app.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// Where things are kept on the phone itself.

/** Small settings, in the app's private storage. */
class DevicePrefs(context: Context) : Prefs {
  private val sp = context.applicationContext.getSharedPreferences("loro.prefs", Context.MODE_PRIVATE)
  override fun get(key: String): String? = sp.getString(key, null)
  override fun set(key: String, value: String?) {
    sp.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()
  }
}

/**
 * The sign-in, encrypted with a key that never leaves this phone's keystore. If the key is ever
 * lost (a restore onto another phone), the person simply signs in again.
 */
class DeviceSessionStore(context: Context) : SessionStore {
  private val sp = context.applicationContext.getSharedPreferences("loro.session", Context.MODE_PRIVATE)
  private var cached: String? = null
  private var loaded = false

  override var token: String?
    @Synchronized get() {
      if (!loaded) {
        cached = read()
        loaded = true
      }
      return cached
    }
    @Synchronized set(value) {
      cached = value
      loaded = true
      write(value)
    }

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    gen.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return gen.generateKey()
  }

  private fun read(): String? = try {
    val iv = sp.getString("iv", null)
    val data = sp.getString("data", null)
    if (iv == null || data == null) {
      null
    } else {
      val cipher = Cipher.getInstance(TRANSFORM)
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
      String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)), Charsets.UTF_8)
    }
  } catch (_: Exception) {
    null
  }

  private fun write(value: String?) {
    try {
      if (value.isNullOrEmpty()) {
        sp.edit().remove("iv").remove("data").apply()
        return
      }
      val cipher = Cipher.getInstance(TRANSFORM)
      cipher.init(Cipher.ENCRYPT_MODE, key())
      val data = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
      sp.edit()
        .putString("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
        .putString("data", Base64.encodeToString(data, Base64.NO_WRAP))
        .apply()
    } catch (_: Exception) {
      // The keystore refused: the sign-in lasts until the app closes, and he signs in again next time.
    }
  }

  private companion object {
    const val ALIAS = "loro.session.key"
    const val TRANSFORM = "AES/GCM/NoPadding"
  }
}
