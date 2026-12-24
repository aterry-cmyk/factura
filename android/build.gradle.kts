// Loro AI for Android (Kotlin + Jetpack Compose). The same Gradle and Android plugin versions the
// current app in mobile/android builds with on GitHub.
buildscript {
  repositories {
    google()
    mavenCentral()
  }
  dependencies {
    // The Android plugin compiles Kotlin itself; this picks which Kotlin it uses.
    classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21")
  }
}
plugins {
  id("com.android.application") version "9.4.1" apply false
  id("org.jetbrains.kotlin.plugin.compose") version "2.4.21" apply false
  id("org.jetbrains.kotlin.plugin.serialization") version "2.4.21" apply false
}
