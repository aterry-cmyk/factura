plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.plugin.compose")
  id("org.jetbrains.kotlin.plugin.serialization")
}

// The build number: set by the GitHub build (-PversionCode=…), 1 on a developer's machine.
val loroVersionCode = (project.findProperty("versionCode") as String?)?.toIntOrNull() ?: 1

android {
  namespace = "com.loroai.app"
  // 37.1: the Compose libraries need at least this.
  compileSdk {
    version = release(37) { minorApiLevel = 1 }
  }

  defaultConfig {
    // The same app as the one in mobile/android, so this arrives as an update to it.
    applicationId = "com.loroai.app"
    minSdk = 26
    targetSdk = 37
    versionCode = loroVersionCode
    versionName = "2.0"
    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    // Where Loro's server lives. -PloroBase=https://… points a build at another copy (the demo, a test).
    buildConfigField("String", "LORO_BASE", "\"${project.findProperty("loroBase") ?: "https://factura-eight.vercel.app"}\"")
  }

  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  buildFeatures {
    compose = true
    buildConfig = true
  }

  testOptions {
    unitTests {
      isReturnDefaultValues = true
      isIncludeAndroidResources = false
    }
  }

  packaging {
    resources.excludes += setOf("META-INF/{AL2.0,LGPL2.1}", "META-INF/versions/9/OSGI-INF/MANIFEST.MF")
  }
}

dependencies {
  val composeBom = platform("androidx.compose:compose-bom:2026.12.00")
  implementation(composeBom)
  implementation("androidx.compose.ui:ui")
  implementation("androidx.compose.ui:ui-graphics")
  implementation("androidx.compose.foundation:foundation")
  implementation("androidx.compose.animation:animation")
  implementation("androidx.compose.material3:material3")
  implementation("androidx.compose.material:material-icons-extended:1.7.8")
  implementation("androidx.compose.ui:ui-tooling-preview")
  debugImplementation("androidx.compose.ui:ui-tooling")

  implementation("androidx.core:core-ktx:1.20.0")
  implementation("androidx.activity:activity-compose:1.13.1")
  implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
  implementation("androidx.webkit:webkit:1.18.0")
  implementation("androidx.browser:browser:1.10.0")

  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
  implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
  implementation("com.squareup.okhttp3:okhttp:5.5.1")

  testImplementation("junit:junit:4.13.2")
  testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
}
