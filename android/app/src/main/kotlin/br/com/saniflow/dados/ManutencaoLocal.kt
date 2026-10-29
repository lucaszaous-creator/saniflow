package br.com.saniflow.dados

import android.content.Context
import br.com.saniflow.core.manutencao.CalibracaoDeInstrumento
import br.com.saniflow.core.manutencao.ChamadoDeManutencao
import br.com.saniflow.core.manutencao.PendenciaDeManutencao
import br.com.saniflow.core.manutencao.PeriodicidadeDeManutencao
import br.com.saniflow.core.manutencao.PlanoPreventivo
import br.com.saniflow.core.manutencao.RegraDeManutencao
import br.com.saniflow.core.manutencao.SituacaoDoChamado
import br.com.saniflow.core.manutencao.UrgenciaDoChamado
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * Última leitura de `/v1/manutencao` (G9), guardada por conta como os
 * fornecedores: planos, chamados e calibrações das unidades que a pessoa lê.
 * Ler funciona sem sinal; gravar precisa de internet (o servidor decide).
 * Não mexe no banco local do app.
 */
class ManutencaoLocal(private val contexto: Context, private val escopo: () -> String) {

    @Serializable data class Realizacao(val feitaEm: String = "", val porNome: String = "", val observacao: String? = null)
    @Serializable data class Plano(
        val id: String, val unidadeId: String = "", val equipamentoId: String = "", val equipamentoNome: String = "Equipamento",
        val titulo: String = "", val periodicidade: String = "MENSAL", val inicio: String = "", val ultimaRealizacao: String? = null,
        val realizacoes: List<Realizacao> = emptyList(), val observacoes: String = "", val ativo: Boolean = true, val versao: Long = 1
    )
    @Serializable data class Chamado(
        val id: String, val unidadeId: String = "", val equipamentoId: String = "", val equipamentoNome: String = "Equipamento",
        val medicaoId: String? = null, val medicaoLeitura: Double? = null, val medicaoEmMillis: Long? = null,
        val descricao: String = "", val urgencia: String = "MEDIA", val situacao: String = "ABERTO", val resolucao: String? = null,
        val abertoPorNome: String = "", val abertoEmMillis: Long = 0, val atendimentoPorNome: String? = null, val atendimentoEmMillis: Long? = null,
        val resolvidoPorNome: String? = null, val resolvidoEmMillis: Long? = null, val versao: Long = 1
    )
    @Serializable data class Calibracao(
        val id: String, val unidadeId: String = "", val equipamentoId: String = "", val equipamentoNome: String = "Equipamento",
        val instrumento: String = "", val calibradoEm: String = "", val padraoDeReferencia: String = "", val desvioC: Double = 0.0,
        val toleranciaC: Double = 1.0, val aprovada: Boolean = true, val validadeMeses: Int = 12, val proximaEm: String = "",
        val certificadoDocumentoId: String? = null, val certificadoTitulo: String? = null, val registradaPorNome: String = "",
        val registradaEmMillis: Long = 0, val versao: Long = 1
    )
    /** O corpo de `/v1/manutencao` (os campos calculados pela API são ignorados: o app calcula no núcleo). */
    @Serializable data class ManutencaoJson(val planos: List<Plano> = emptyList(), val chamados: List<Chamado> = emptyList(), val calibracoes: List<Calibracao> = emptyList())
    @Serializable data class Copia(val atualizadaEm: String, val dados: ManutencaoJson)

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun arquivo(): File {
        val nome = MessageDigest.getInstance("SHA-256").digest(escopo().toByteArray()).joinToString("") { "%02x".format(it) }.take(32)
        return File(contexto.filesDir, "manutencao/$nome.json").apply { parentFile?.mkdirs() }
    }

    fun ler(): Copia? = runCatching { json.decodeFromString(Copia.serializer(), arquivo().readText()) }.getOrNull()

    fun guardar(dados: ManutencaoJson): Copia {
        val copia = Copia(LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm")), dados)
        val destino = arquivo(); val temporario = File(destino.parentFile, destino.name + ".tmp")
        temporario.writeText(json.encodeToString(Copia.serializer(), copia))
        if (!temporario.renameTo(destino)) { destino.delete(); temporario.renameTo(destino) }
        return copia
    }

    companion object {
        private fun data(iso: String?): LocalDate? = iso?.takeIf { it.length >= 10 }?.let { runCatching { LocalDate.parse(it.take(10)) }.getOrNull() }

        fun plano(p: Plano): PlanoPreventivo? {
            val periodicidade = PeriodicidadeDeManutencao.de(p.periodicidade) ?: return null
            val inicio = data(p.inicio) ?: return null
            return PlanoPreventivo(p.id, p.unidadeId, p.equipamentoId, p.equipamentoNome, p.titulo, periodicidade, inicio, data(p.ultimaRealizacao), p.ativo)
        }

        fun calibracao(c: Calibracao): CalibracaoDeInstrumento? {
            val em = data(c.calibradoEm) ?: return null
            return CalibracaoDeInstrumento(c.id, c.unidadeId, c.equipamentoId, c.equipamentoNome, em, c.desvioC, c.toleranciaC, c.validadeMeses, c.registradaEmMillis)
        }

        fun chamado(c: Chamado): ChamadoDeManutencao? {
            val urgencia = UrgenciaDoChamado.de(c.urgencia) ?: return null
            val situacao = SituacaoDoChamado.de(c.situacao) ?: return null
            return ChamadoDeManutencao(c.id, c.unidadeId, c.equipamentoId, c.equipamentoNome, urgencia, situacao)
        }

        /** Pendências de uma unidade, com a regra do núcleo. Tipo desconhecido (servidor mais novo) fica de fora. */
        fun pendencias(dados: ManutencaoJson, unidadeId: String?, hoje: LocalDate): List<PendenciaDeManutencao> {
            val daUnidade: (String) -> Boolean = { unidadeId == null || it == unidadeId }
            return RegraDeManutencao.pendencias(
                dados.planos.filter { daUnidade(it.unidadeId) }.mapNotNull(::plano),
                dados.calibracoes.filter { daUnidade(it.unidadeId) }.mapNotNull(::calibracao),
                dados.chamados.filter { daUnidade(it.unidadeId) }.mapNotNull(::chamado),
                hoje
            )
        }
    }
}
