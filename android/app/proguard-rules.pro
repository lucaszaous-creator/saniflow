# O núcleo de domínio é serializado para a fila de sincronização; manter os
# nomes evita que um registro gravado antes da atualização deixe de ser lido.
-keep class br.com.saniflow.core.** { *; }
-keepclassmembers class br.com.saniflow.dados.rede.** { *; }

# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class br.com.saniflow.**$$serializer { *; }
-keepclassmembers class br.com.saniflow.** { *** Companion; }
-keepclasseswithmembers class br.com.saniflow.** { kotlinx.serialization.KSerializer serializer(...); }
