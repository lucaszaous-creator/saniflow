package br.com.saniflow.core

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textoOuNulo
import br.com.saniflow.core.appcc.textos
import br.com.saniflow.core.manutencao.CalibracaoDeInstrumento
import br.com.saniflow.core.manutencao.ChamadoDeManutencao
import br.com.saniflow.core.manutencao.PeriodicidadeDeManutencao
import br.com.saniflow.core.manutencao.PlanoPreventivo
import br.com.saniflow.core.manutencao.RegraDeManutencao
import br.com.saniflow.core.manutencao.SituacaoDoChamado
import br.com.saniflow.core.manutencao.UrgenciaDoChamado
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals

/** Manutenção, chamados e calibração (G9): a mesma tabela que api/test/manutencao.test.js confere. */
class ManutencaoTest {

    @Suppress("UNCHECKED_CAST")
    private val arquivo = JsonSimples.ler(checkNotNull(javaClass.getResource("/manutencao-casos.json")).readText()) as Map<String, Any?>
    private val hoje = LocalDate.parse(arquivo.texto("hoje"))
    private fun data(v: String?) = v?.let(LocalDate::parse)
    private fun Map<String, Any?>.numero(chave: String) = (this[chave] as Number).toDouble()

    @Test
    fun `proxima preventiva conta da ultima realizacao e respeita mes curto`() {
        val casos = arquivo.objetos("proximasPreventivas")
        assertEquals(8, casos.size)
        for (caso in casos) {
            val proxima = RegraDeManutencao.proximaPreventiva(LocalDate.parse(caso.texto("inicio")), data(caso.textoOuNulo("ultima")),
                checkNotNull(PeriodicidadeDeManutencao.de(caso.texto("periodicidade"))))
            assertEquals(LocalDate.parse(caso.texto("proxima")), proxima, caso.texto("nome"))
        }
    }

    @Test
    fun `prazo com aviso antes de vencer`() {
        for (caso in arquivo.objetos("prazos")) {
            val prazo = RegraDeManutencao.prazo(LocalDate.parse(caso.texto("vencimento")), hoje, caso.numero("aviso").toLong())
            assertEquals(caso.texto("codigo"), prazo.codigo.name, caso.texto("vencimento"))
            assertEquals(caso.texto("texto"), prazo.texto, caso.texto("vencimento"))
        }
    }

    @Test
    fun `tolerancia em centesimos e proxima calibracao`() {
        for (caso in arquivo.objetos("tolerancias")) {
            assertEquals(caso["dentro"] as Boolean, RegraDeManutencao.dentroDaTolerancia(caso.numero("desvio"), caso.numero("tolerancia")), caso.toString())
        }
        for (caso in arquivo.objetos("proximasCalibracoes")) {
            assertEquals(LocalDate.parse(caso.texto("proxima")),
                RegraDeManutencao.proximaCalibracao(LocalDate.parse(caso.texto("calibradoEm")), caso.numero("meses").toInt()))
        }
        for (caso in arquivo.objetos("graus")) assertEquals(caso.texto("texto"), RegraDeManutencao.graus(caso.numero("valor")))
    }

    @Test
    fun `chamado abre com descricao e urgencia e so a gestao move`() {
        for (caso in arquivo.objetos("aberturas")) {
            assertEquals(caso.textoOuNulo("motivo"), RegraDeManutencao.erroNaAbertura(caso.texto("descricao"), caso.textoOuNulo("urgencia")), caso.texto("descricao"))
        }
        for (caso in arquivo.objetos("transicoes")) {
            val motivo = RegraDeManutencao.erroNaTransicao(checkNotNull(SituacaoDoChamado.de(caso.texto("antes"))),
                checkNotNull(SituacaoDoChamado.de(caso.texto("depois"))), caso["gestao"] as Boolean, caso.textoOuNulo("resolucao"))
            assertEquals(caso.textoOuNulo("motivo"), motivo, caso.toString())
        }
        for (caso in arquivo.objetos("proximasSituacoes")) {
            assertEquals(caso.textos("situacoes"),
                RegraDeManutencao.proximasSituacoes(checkNotNull(SituacaoDoChamado.de(caso.texto("atual"))), caso["gestao"] as Boolean).map { it.name })
        }
    }

    @Test
    fun `pendencias na ordem do mais grave`() {
        @Suppress("UNCHECKED_CAST") val bloco = arquivo["pendencias"] as Map<String, Any?>
        val planos = bloco.objetos("planos").map {
            PlanoPreventivo(it.texto("id"), it.texto("unidadeId"), it.texto("equipamentoId"), it.texto("equipamentoNome"), it.texto("titulo"),
                checkNotNull(PeriodicidadeDeManutencao.de(it.texto("periodicidade"))), LocalDate.parse(it.texto("inicio")),
                data(it.textoOuNulo("ultimaRealizacao")), it["ativo"] as Boolean)
        }
        val calibracoes = bloco.objetos("calibracoes").map {
            CalibracaoDeInstrumento(it.texto("id"), it.texto("unidadeId"), it.texto("equipamentoId"), it.texto("equipamentoNome"),
                LocalDate.parse(it.texto("calibradoEm")), it.numero("desvioC"), it.numero("toleranciaC"), it.numero("validadeMeses").toInt(),
                it.numero("registradaEmMillis").toLong())
        }
        val chamados = bloco.objetos("chamados").map {
            ChamadoDeManutencao(it.texto("id"), it.texto("unidadeId"), it.texto("equipamentoId"), it.texto("equipamentoNome"),
                checkNotNull(UrgenciaDoChamado.de(it.texto("urgencia"))), checkNotNull(SituacaoDoChamado.de(it.texto("situacao"))))
        }
        val esperado = bloco.objetos("esperado").map { listOf(it.texto("tipo"), it.texto("equipamentoId"), it.texto("titulo"), it.texto("detalhe"), it["critica"]) }
        val obtido = RegraDeManutencao.pendencias(planos, calibracoes, chamados, hoje).map { listOf(it.tipo.name, it.equipamentoId, it.titulo, it.detalhe, it.critica) }
        assertEquals(esperado, obtido)
    }

    @Test
    fun `mensagens iguais as da API`() {
        @Suppress("UNCHECKED_CAST") val mensagens = arquivo["mensagens"] as Map<String, Any?>
        assertEquals(mensagens.keys, RegraDeManutencao.MENSAGENS.keys)
        for ((codigo, frase) in mensagens) assertEquals(frase, RegraDeManutencao.mensagem(codigo), codigo)
    }
}
