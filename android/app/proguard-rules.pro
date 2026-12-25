# Keep Capacitor plugins and MyFin encrypted SQLCipher classes intact under R8 release shrinking.
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

-keep class ir.myfin.app.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public *;
}

-keep class net.zetetic.** { *; }
-keepclassmembers class net.zetetic.** { *; }
-keep class androidx.sqlite.** { *; }
-dontwarn net.zetetic.**
