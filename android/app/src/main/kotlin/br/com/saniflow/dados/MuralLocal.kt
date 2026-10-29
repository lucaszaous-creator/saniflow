package br.com.saniflow.dados

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Último mural de avisos baixado, guardado por conta (o mesmo escopo do banco
 * local), para a equipe ler os avisos sem sinal. Confirmar a leitura precisa de
 * rede: o servidor grava a hora e confere a versão do aviso.
 */
class MuralLocal(private val contexto: Context, private val escopo: () -> String) {

    @Serializable data class PessoaDaLeitura(val pessoaId: String = "", val nome: String = "", val perfil: String = "", val lidoEm: String? = null)
    @Serializable data class Aviso(
        val id: String,
        val unidadeId: String? = null,
        val unidadeNome: String? = null,
        val titulo: String = "",
        val texto: String = "",
        val importante: Boolean = false,
        val validoAte: String? = null,
        val autorNome: String = "",
        val publicadoEm: String = "",
        val alteradoEm: String = "",
        val encerradoEm: String? = null,
        val expirado: Boolean = false,
        val versao: Long = 1,
        val lidoEm: String? = null,
        /** Só para a gestão: quem recebe e quem já confirmou. */
        val leitura: List<PessoaDaLeitura>? = null
    ) {
        val emVigor: Boolean get() = encerradoEm == null && !expirado
    }
    /** O corpo de `/v1/mural`. */
    @Serializable data class MuralJson(val gestao: Boolean = false, val avisos: List<Aviso> = emptyList())
    @Serializable data class Leitura(val id: String, val lidoEm: String)
    @Serializable data class Copia(val atualizadaEm: String, val gestao: Boolean, val avisos: List<Aviso>)

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun arquivo(): File {
        val nome = MessageDigest.getInstance("SHA-256").digest(escopo().toByteArray()).joinToString("") { "%02x".format(it) }.take(32)
        return File(contexto.filesDir, "mural/$nome.json").apply { parentFile?.mkdirs() }
    }

    fun ler(): Copia? = runCatching { json.decodeFromString(Copia.serializer(), arquivo().readText()) }.getOrNull()

    fun guardar(mural: MuralJson): Copia = gravar(Copia(agora(), mural.gestao, mural.avisos))

    /** Depois do "Li e entendi" aceito: a cópia guardada já mostra a confirmação. */
    fun marcarLido(leitura: Leitura): Copia? = ler()?.let { c ->
        gravar(c.copy(avisos = c.avisos.map { if (it.id == leitura.id) it.copy(lidoEm = leitura.lidoEm) else it }))
    }

    private fun gravar(copia: Copia): Copia {
        val destino = arquivo(); val temporario = File(destino.parentFile, destino.name + ".tmp")
        temporario.writeText(json.encodeToString(Copia.serializer(), copia))
        if (!temporario.renameTo(destino)) { destino.delete(); temporario.renameTo(destino) }
        return copia
    }

    private fun agora() = LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm"))

    companion object {
        private val CURTA = DateTimeFormatter.ofPattern("dd/MM 'às' HH:mm")
        private val DIA = DateTimeFormatter.ofPattern("dd/MM/yyyy")

        /** Avisos em vigor, na ordem da tela: a ler primeiro, importantes antes, mais novos antes. */
        fun ordenados(copia: Copia): List<Aviso> = copia.avisos.filter { it.emVigor }.sortedWith(
            compareBy<Aviso> { it.lidoEm != null && !copia.gestao }.thenByDescending { it.importante }.thenByDescending { it.publicadoEm }
        )

        /** Quantos avisos em vigor a pessoa ainda não confirmou (a gestão não confirma). */
        fun naoLidos(copia: Copia?): Int = if (copia == null || copia.gestao) 0 else copia.avisos.count { it.emVigor && it.lidoEm == null }

        /** `2026-10-28T14:05:00Z` → `28/10 às 11:05` no fuso do aparelho. */
        fun quando(iso: String?): String = iso?.let {
            runCatching { Instant.parse(it).atZone(ZoneId.systemDefault()).format(CURTA) }.getOrNull()
        } ?: ""

        fun dia(iso: String?): String = iso?.let { runCatching { java.time.LocalDate.parse(it.take(10)).format(DIA) }.getOrNull() } ?: ""
    }
}
