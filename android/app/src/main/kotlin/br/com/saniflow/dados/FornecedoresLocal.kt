package br.com.saniflow.dados

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/**
 * Última lista de fornecedores ativos, guardada por conta (o mesmo escopo do
 * banco local), para a consulta funcionar no recebimento sem sinal.
 */
class FornecedoresLocal(private val contexto: Context, private val escopo: () -> String) {

    @Serializable data class Documento(val tipo: String = "", val numero: String = "", val validade: String? = null)
    @Serializable data class Fornecedor(
        val id: String, val nome: String, val cnpj: String = "", val contato: String = "",
        val categorias: List<String> = emptyList(), val documentos: List<Documento> = emptyList()
    )
    @Serializable data class Lista(val atualizadaEm: String, val fornecedores: List<Fornecedor>)
    data class Situacao(val ordem: Int, val texto: String)

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun arquivo(): File {
        val nome = MessageDigest.getInstance("SHA-256").digest(escopo().toByteArray()).joinToString("") { "%02x".format(it) }.take(32)
        return File(contexto.filesDir, "fornecedores/$nome.json").apply { parentFile?.mkdirs() }
    }

    fun ler(): Lista? = runCatching { json.decodeFromString(Lista.serializer(), arquivo().readText()) }.getOrNull()

    /** Guarda a lista recebida do servidor (o array de `/v1/fornecedores`) e devolve o que ficou gravado. */
    fun guardar(fornecedores: List<Fornecedor>): Lista {
        val lista = Lista(LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm")), fornecedores)
        val destino = arquivo(); val temporario = File(destino.parentFile, destino.name + ".tmp")
        temporario.writeText(json.encodeToString(Lista.serializer(), lista))
        if (!temporario.renameTo(destino)) { destino.delete(); temporario.renameTo(destino) }
        return lista
    }

    companion object {
        /** Mesma régua do portal (fornecedores.js): avisa 30 dias antes. */
        const val AVISO_DIAS = 30L
        private val BR = DateTimeFormatter.ofPattern("dd/MM/yyyy")

        fun situacao(d: Documento, hoje: LocalDate): Situacao {
            val validade = d.validade?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return Situacao(3, "Sem validade")
            val dias = ChronoUnit.DAYS.between(hoje, validade)
            return when {
                dias < 0 -> Situacao(0, "Vencido em ${validade.format(BR)}")
                dias == 0L -> Situacao(1, "Vence hoje")
                dias <= AVISO_DIAS -> Situacao(1, "Vence em $dias ${if (dias == 1L) "dia" else "dias"}")
                else -> Situacao(2, "Válido até ${validade.format(BR)}")
            }
        }

        /** Quem tem documento vencido primeiro; depois quem vence logo; depois por nome. */
        fun ordenados(lista: List<Fornecedor>, hoje: LocalDate): List<Fornecedor> = lista.sortedWith(
            compareBy<Fornecedor> { f -> f.documentos.minOfOrNull { situacao(it, hoje).ordem } ?: 4 }.thenBy { it.nome.lowercase() }
        )
    }
}
