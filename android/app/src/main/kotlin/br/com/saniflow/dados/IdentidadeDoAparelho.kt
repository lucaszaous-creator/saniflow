package br.com.saniflow.dados

import android.content.Context
import java.util.UUID

/** allowBackup=false impede que a identidade seja clonada para outro aparelho. */
class IdentidadeDoAparelho(contexto: Context) {
    private val preferencias = contexto.applicationContext.getSharedPreferences("identidade_do_aparelho", Context.MODE_PRIVATE)
    @Synchronized fun obter(): String {
        preferencias.getString("uuid", null)?.let { return UUID.fromString(it).toString() }
        return UUID.randomUUID().toString().also {
            check(preferencias.edit().putString("uuid", it).commit()) { "Não foi possível guardar a identidade do aparelho." }
        }
    }
}
