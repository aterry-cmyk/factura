# kotlinx.serialization: keep the generated serializers of the app's own models.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class com.loroai.app.** {
    *** Companion;
}
-keepclasseswithmembers class com.loroai.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.loroai.app.**$$serializer { *; }
# OkHttp ships its own rules; these silence optional platforms it probes for.
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
