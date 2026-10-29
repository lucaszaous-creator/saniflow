package br.com.saniflow.dados

import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.core.relatorio.Acao5W2H
import br.com.saniflow.core.relatorio.AreaDaExportacao
import br.com.saniflow.core.relatorio.PacoteDeExportacao
import br.com.saniflow.core.relatorio.PlanilhaCsv
import br.com.saniflow.core.relatorio.RotulosDaExportacao
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import br.com.saniflow.dados.local.paraDominio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

/**
 * Exportação CSV dos registros da unidade ativa (docs/plano-ondas-1-4.md, item 4).
 *
 * Lê o banco local deste aparelho (inclusive o que ainda não sincronizou) e
 * monta o mesmo pacote do portal: um .zip com uma planilha por área e o
 * LEIA-ME. Formato, colunas e rótulos vêm do núcleo (`relatorio/ExportacaoCsv.kt`),
 * que o portal repete em `site/portal/exportacao.js`.
 */
class ExportadorDeRegistros(private val app: SaniflowApp) {

    data class Resultado(val arquivo: File, val total: Int, val periodo: String)

    suspend fun gerar(de: LocalDate, ate: LocalDate, agora: Instant = Instant.now()): Resultado = withContext(Dispatchers.IO) {
        val sessao = app.estadoDaSessao()
        require(sessao.perfil.conduzVisita) { "A exportação é da responsável técnica e da nutricionista." }
        val unidade = requireNotNull(sessao.unidadeAtual) { "Escolha a unidade antes de exportar." }.valor
        require(!de.isAfter(ate)) { "A data final precisa ser igual ou depois da inicial." }
        val nomeDaUnidade = sessao.nomeDaUnidadeAtual.ifBlank { "Unidade" }
        val banco = app.banco
        val cadastro = banco.cadastroDao()
        val inicio = de.atStartOfDay(PlanilhaCsv.FUSO).toInstant()
        val fim = ate.atTime(LocalTime.MAX).atZone(PlanilhaCsv.FUSO).toInstant()
        val hoje = agora.atZone(PlanilhaCsv.FUSO).toLocalDate()
        val noPeriodo = { instante: Instant -> !instante.isBefore(inicio) && !instante.isAfter(fim) }
        val pessoas = cadastro.profissionaisAgora().associate { it.id to it.nome }
        val pessoa = { id: String -> pessoas[id] ?: "Profissional" }
        val celsius = { valor: Double? -> PlanilhaCsv.numero(valor) }

        val temperaturas = banco.temperaturaDao().doPeriodoAgora(unidade, inicio, fim).sortedBy { it.em }.map { m ->
            val dentro = if (m.minimo == null || m.maximo == null) null else m.leitura >= m.minimo && m.leitura <= m.maximo
            listOf(m.id, nomeDaUnidade, unidade, m.nomeDoEquipamento, m.equipamentoId, PlanilhaCsv.dataHora(m.em),
                celsius(m.leitura), celsius(m.minimo), celsius(m.maximo), RotulosDaExportacao.resultadoDaTemperatura(dentro),
                m.autorNome, m.acaoCorretiva.orEmpty(), m.acaoAutorNome.orEmpty(), PlanilhaCsv.dataHora(m.acaoCorretivaEm))
        }

        val resfriamentos = banco.temperaturaDao().doDossie(unidade, inicio, fim).map { r ->
            val dominio = r.paraDominio()
            val estado = AnaliseDeResfriamento.estado(dominio, agora)
            listOf(r.id, nomeDaUnidade, unidade, r.nomeDoProduto, r.codigoDoLote.orEmpty(), r.loteId.orEmpty(), PlanilhaCsv.dataHora(r.iniciadoEm),
                celsius(r.temperaturaInicial), celsius(r.temperaturaAlvo), PlanilhaCsv.inteiro(r.limiteEmHoras), celsius(estado.temperaturaAtual),
                PlanilhaCsv.dataHora(r.concluidoEm), estado.situacao.rotulo, r.autorNome,
                dominio.leituras.sortedBy { it.em }.joinToString(" | ") { "${PlanilhaCsv.dataHora(it.em)} ${celsius(it.temperatura)} °C" })
        }

        // Lote entra pelo preparo ou pela baixa no período, como no portal.
        val lotesDao = banco.loteDao()
        val lotes = (lotesDao.doPeriodoAgora(unidade, de.atStartOfDay(), ate.atTime(LocalTime.MAX)) + lotesDao.baixadosNoPeriodo(unidade, inicio, fim))
            .distinctBy { it.id }.sortedBy { it.manipuladoEm }.map { l ->
                listOf(l.id, l.codigo, nomeDaUnidade, unidade, l.nomeDoProduto, PlanilhaCsv.data(l.manipuladoEm.toLocalDate()), PlanilhaCsv.data(l.venceEm.toLocalDate()),
                    PlanilhaCsv.numero(l.quantidade, 2), l.autorNome, RotulosDaExportacao.situacaoDoLote(l.baixaMotivo != null, l.venceEm.toLocalDate(), hoje),
                    PlanilhaCsv.data(l.baixaEm), RotulosDaExportacao.motivoDaBaixa(l.baixaMotivo),
                    l.baixaMotivo?.let { PlanilhaCsv.simOuNao(RotulosDaExportacao.contaComoPerda(it)) }.orEmpty(),
                    l.baixaMotivo?.let { PlanilhaCsv.numero(l.baixaQuantidade, 2) }.orEmpty(), if (l.baixaMotivo != null) l.unidadeDeMedida else "",
                    l.baixaAutorNome.orEmpty(), l.baixaObservacao.orEmpty(),
                    // Só RT e nutricionista chegam aqui, e as duas veem custo.
                    l.baixaCustoEstimado?.let { PlanilhaCsv.numero(it / 100.0, 2) }.orEmpty())
            }

        val visitaDao = banco.visitaDao()
        val visitas = visitaDao.daUnidade(unidade, Int.MAX_VALUE).first().filter { noPeriodo(it.iniciadaEm) }.sortedBy { it.iniciadaEm }.map { v ->
            val respostas = visitaDao.respostasAgora(v.id)
            // Nota só de visita encerrada, recalculada pelo modelo que ela usou (como no Início e no portal).
            val nota = if (v.encerradaEm == null) null else cadastro.roteiro(v.roteiroId)?.paraDominio()?.let { roteiro ->
                runCatching { ScoreDeConformidade.de(v.paraDominio(respostas = respostas.associate { Id(it.itemId) to it.paraDominio() }), roteiro).percentual }.getOrNull()
            }
            listOf(v.id, nomeDaUnidade, unidade, v.nomeDoRoteiro, PlanilhaCsv.dataHora(v.iniciadaEm), pessoa(v.donoId),
                RotulosDaExportacao.situacaoDaVisita(v.situacao), PlanilhaCsv.inteiro(nota), PlanilhaCsv.inteiro(respostas.size),
                PlanilhaCsv.inteiro(respostas.count { it.resposta.uppercase() == "NAO_CONFORME" }))
        }

        val naoConformidades = visitaDao.todasDaUnidade(unidade).first().filter { noPeriodo(it.abertaEm) }.sortedBy { it.abertaEm }.map { nc ->
            listOf(nc.id, nomeDaUnidade, unidade, nc.descricao, if (nc.itemId != null) "Item de roteiro" else "Visita", RotulosDaExportacao.gravidade(nc.gravidade),
                PlanilhaCsv.data(nc.abertaEm), nc.responsavel, PlanilhaCsv.data(nc.prazo),
                RotulosDaExportacao.situacaoDaNaoConformidade(nc.situacaoAcao, nc.fechadaEm != null),
                nc.acaoCorretiva.orEmpty(), nc.execucaoDescricao.orEmpty(), PlanilhaCsv.dataHora(nc.execucaoEm), RotulosDaExportacao.eficacia(nc.resultadoEficacia),
                nc.verificacaoDescricao.orEmpty(), PlanilhaCsv.dataHora(nc.verificacaoEm),
                nc.porQue.orEmpty(), nc.onde.orEmpty(), nc.como.orEmpty(), Acao5W2H.custoNoCsv(nc.custoEstimadoCentavos), nc.visitaId)
        }

        // Documentos saem todos: valem até serem substituídos.
        val documentosDaUnidade = cadastro.documentosAgora(unidade)
        val substituidos = documentosDaUnidade.mapNotNull { it.substituiVersao }.toSet()
        val documentos = documentosDaUnidade.sortedBy { it.titulo }.map { d ->
            listOf(d.id, nomeDaUnidade, unidade, d.titulo, runCatching { TipoDocumento.valueOf(d.tipo).rotulo }.getOrDefault(d.tipo), PlanilhaCsv.inteiro(d.versao),
                PlanilhaCsv.data(d.emitidoEm), PlanilhaCsv.data(d.venceEm), RotulosDaExportacao.situacaoDoDocumento(d.venceEm, hoje, d.id in substituidos),
                d.substituiVersao.orEmpty(), d.arquivoCaminho?.let { File(it).name } ?: if (d.anexoId != null) "PDF anexado" else "Sem arquivo")
        }

        val agenda = cadastro.compromissosNoPeriodoAgora(de.atStartOfDay(), ate.atTime(LocalTime.MAX)).filter { it.unidadeId == unidade }.map { c ->
            val tipo = RotulosDaExportacao.tipoDeCompromisso(c.tipo)
            listOf(c.id, c.nomeDaUnidade.ifBlank { nomeDaUnidade }, unidade, PlanilhaCsv.dataHora(c.quando), PlanilhaCsv.inteiro(c.duracaoEmMinutos), tipo,
                c.observacao?.takeIf(String::isNotBlank) ?: tipo, pessoa(c.profissionalId), RotulosDaExportacao.situacaoDoCompromisso(c.situacao))
        }

        val planilhas = listOf(
            AreaDaExportacao.TEMPERATURAS to temperaturas, AreaDaExportacao.RESFRIAMENTOS to resfriamentos,
            AreaDaExportacao.LOTES to lotes, AreaDaExportacao.VISITAS to visitas, AreaDaExportacao.NAO_CONFORMIDADES to naoConformidades,
            AreaDaExportacao.DOCUMENTOS to documentos, AreaDaExportacao.AGENDA to agenda
        )
        val total = planilhas.sumOf { it.second.size }
        require(total > 0) { "Nenhum registro desta unidade no período escolhido." }

        val periodo = "${PlanilhaCsv.data(de)} a ${PlanilhaCsv.data(ate)}"
        val identidade = app.identidadeLocal.ler()?.first?.takeIf { it.personalizada }
        val leia = PacoteDeExportacao.leiaMe(
            organizacao = identidade?.nomeDeExibicao.orEmpty(), unidade = nomeDaUnidade, periodo = periodo,
            geradoEm = agora, geradoPor = sessao.nome.ifBlank { "Equipe" },
            contagem = planilhas.map { (area, linhas) -> area to linhas.size },
            demonstracao = sessao.emDemonstracao || sessao.dadosDeDemonstracao
        )
        val arquivos = planilhas.map { (area, linhas) ->
            val colunas = if (area == AreaDaExportacao.LOTES) area.colunas + AreaDaExportacao.COLUNA_DE_CUSTO else area.colunas
            area.arquivo to PlanilhaCsv.arquivo(colunas, linhas).toByteArray(Charsets.UTF_8)
        } + ("LEIA-ME.txt" to leia.toByteArray(Charsets.UTF_8))

        // Dentro de `compartilhar/`, a pasta de cache que o FileProvider já expõe.
        val pasta = File(app.cacheDir, "compartilhar").apply { mkdirs() }
        pasta.listFiles { f -> f.name.startsWith("bopra-registros-") }?.forEach { it.delete() }
        val nome = "bopra-registros-${apelido(nomeDaUnidade)}-$de-a-$ate.zip"
        val arquivo = File(pasta, nome).apply { writeBytes(PacoteDeExportacao.zip(arquivos, agora)) }
        Resultado(arquivo, total, periodo)
    }

    private fun apelido(texto: String): String =
        java.text.Normalizer.normalize(texto, java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")
            .lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-').take(40).ifBlank { "unidade" }
}
