package br.com.saniflow.dados.repositorio

import androidx.room.withTransaction
import br.com.saniflow.dados.local.BancoLocal

import br.com.saniflow.core.cadastro.RascunhoDeProduto
import br.com.saniflow.core.cadastro.RascunhoDeInsumo
import br.com.saniflow.core.cadastro.RascunhoDeFichaTecnica
import br.com.saniflow.core.cadastro.ValidacaoDeProduto
import br.com.saniflow.core.cadastro.ValidacaoDeInsumo
import br.com.saniflow.core.cadastro.ValidacaoDeFichaTecnica
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.checklist.Comparativo
import br.com.saniflow.core.checklist.ComparativoDeVisitas
import br.com.saniflow.core.checklist.PontoDeConformidade
import br.com.saniflow.core.checklist.ModelosDeVisita
import br.com.saniflow.core.checklist.RespostaTipada
import br.com.saniflow.dados.local.itensExtras
import kotlinx.serialization.json.jsonObject
import br.com.saniflow.core.documento.DocumentoNaLista
import br.com.saniflow.core.documento.PastaDaUnidade
import br.com.saniflow.core.documento.SituacaoDoDocumento
import br.com.saniflow.core.relatorio.DossieDeInspecao
import br.com.saniflow.core.relatorio.SecaoDoDossie
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Coordenada
import br.com.saniflow.core.modelo.Compromisso
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.Profissional
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.relatorio.ResumoDaUnidade
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.EventoDeTrilha
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.ComposicaoJson
import br.com.saniflow.dados.local.IngredienteJson
import br.com.saniflow.dados.local.PassoJson
import br.com.saniflow.dados.local.AnexoDao
import br.com.saniflow.dados.local.LoteDao
import br.com.saniflow.dados.local.SincronizacaoDao
import br.com.saniflow.dados.local.TemperaturaDao
import br.com.saniflow.dados.local.VisitaDao
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import br.com.saniflow.dados.local.paraJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.first
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Cadastro, agenda e fichas técnicas.
 *
 * O cadastro chega pela sincronização. O aplicativo também cria produtos para
 * a operação e mantém o cadastro de insumos para os perfis técnicos, que não
 * precisam interromper o trabalho para abrir o painel web.
 *
 * A separação original continua protegida: produtos exigem perfil que edita
 * cadastro, e insumos exigem perfil autorizado a ver custos. Toda alteração
 * entra na trilha e na fila de saída com autoria.
 */
class RepositorioDeCadastro(
    private val banco: BancoLocal,
    private val cadastroDao: CadastroDao,
    private val loteDao: LoteDao,
    private val temperaturaDao: TemperaturaDao,
    private val visitaDao: VisitaDao,
    private val anexoDao: AnexoDao,
    private val sincronizacaoDao: SincronizacaoDao,
    private val auditoria: Auditoria,
    private val permissaoDeEscrita: PermissaoDeEscrita,
    private val fuso: ZoneId = ZoneId.systemDefault()
) {

    fun unidades(): Flow<List<Unidade>> =
        cadastroDao.unidades().map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun unidade(id: Id): Unidade? = cadastroDao.unidade(id.valor)?.paraDominio()

    fun profissionais(): Flow<List<Profissional>> =
        cadastroDao.profissionais().map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun profissional(id: Id): Profissional? = cadastroDao.profissional(id.valor)?.paraDominio()

    fun produtos(unidadeId: Id): Flow<List<Produto>> =
        cadastroDao.produtosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun locais(unidadeId: Id) = cadastroDao.locaisDaUnidade(unidadeId.valor)

    fun documentos(unidadeId: Id): Flow<List<Documento>> =
        cadastroDao.documentosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun roteiros() = cadastroDao.roteiros().map { linhas -> linhas.mapNotNull { it.paraDominio() } }

    // ── Agenda ────────────────────────────────────────────────────────────

    fun agendaDoMes(profissionalId: Id, mes: LocalDate): Flow<List<Compromisso>> {
        val primeiro = mes.withDayOfMonth(1).atStartOfDay()
        val ultimo = mes.withDayOfMonth(mes.lengthOfMonth()).atTime(LocalTime.MAX)
        return cadastroDao.agenda(profissionalId.valor, primeiro, ultimo)
            .map { linhas -> linhas.map { it.paraDominio() } }
    }

    fun agendaDoDia(profissionalId: Id, dia: LocalDate): Flow<List<Compromisso>> =
        cadastroDao.agenda(profissionalId.valor, dia.atStartOfDay(), dia.atTime(LocalTime.MAX))
            .map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun atualizarCompromisso(compromissoId: Id, situacao: SituacaoCompromisso, autoria: Autoria) {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        banco.withTransaction {
            val atual = requireNotNull(cadastroDao.compromissoAgora(compromissoId.valor)) { "Compromisso indisponível." }
            permissaoDeEscrita.exigirModulo(Id(atual.unidadeId), "agenda")
            require(atual.profissionalId == autoria.profissionalId.valor) { "Este compromisso está atribuído a outra pessoa." }
            require(!atual.pendente) { "Aguarde a sincronização da alteração anterior antes de atualizar novamente." }
            require(atual.versaoNoServidor != null) { "Sincronize a agenda antes de alterar este compromisso." }
            if (atual.situacao == situacao.name) return@withTransaction
            val corpo = kotlinx.serialization.json.buildJsonObject {
                put("unidadeId", kotlinx.serialization.json.JsonPrimitive(atual.unidadeId))
                put("situacao", kotlinx.serialization.json.JsonPrimitive(situacao.name))
            }.toString()
            cadastroDao.salvarCompromissos(listOf(atual.copy(situacao = situacao.name, pendente = true, atualizadoEm = autoria.em)))
            auditoria.registrar(entidade = Entidade.COMPROMISSO, registroId = compromissoId,
                tipo = TipoDeAlteracao.ATUALIZACAO, acao = AcaoDeTrilha.ALTERACAO,
                descricao = "Compromisso: ${situacao.rotulo}", corpo = corpo, autoria = autoria,
                unidadeId = Id(atual.unidadeId), valorAnterior = atual.situacao,
                valorNovo = situacao.name, versaoBase = atual.versaoNoServidor)
        }
    }

    // ── Fichas técnicas ───────────────────────────────────────────────────

    fun fichas(unidadeId: Id): Flow<List<FichaTecnica>> =
        cadastroDao.fichasDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun insumos(unidadeId: Id): Flow<List<Insumo>> =
        cadastroDao.insumosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    /** Para as listas de escolha: arquivado não entra em ficha nova. */
    fun insumosAtivos(unidadeId: Id): Flow<List<Insumo>> =
        cadastroDao.insumosAtivosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun insumosArquivados(unidadeId: Id): Flow<Set<Id>> =
        cadastroDao.insumosDaUnidade(unidadeId.valor).map { linhas -> linhas.filter { it.arquivado }.map { Id(it.id) }.toSet() }

    fun fichasArquivadas(unidadeId: Id): Flow<Set<Id>> =
        cadastroDao.fichasDaUnidade(unidadeId.valor).map { linhas -> linhas.filter { it.arquivado }.map { Id(it.id) }.toSet() }

    /**
     * Arquiva ou desarquiva um insumo.
     *
     * O corpo vai inteiro, com `arquivado`, como pede o contrato: arquivar não
     * apaga o insumo das fichas que já o usam, só tira das listas de escolha.
     */
    suspend fun arquivarInsumo(id: Id, arquivado: Boolean, autoria: Autoria, perfil: Perfil): ResultadoDoInsumo {
        if (!permissaoDeEscrita.permiteCadastroTecnico() || !perfil.veCusto) return ResultadoDoInsumo.SemPermissao
        return banco.withTransaction {
            val linha = cadastroDao.insumo(id.valor)
                ?: return@withTransaction ResultadoDoInsumo.Invalido(listOf("Este insumo não está mais disponível nesta unidade."))
            if (linha.arquivado == arquivado) return@withTransaction ResultadoDoInsumo.Salvo(linha.paraDominio())
            val insumo = linha.paraDominio()
            cadastroDao.arquivarInsumo(id.valor, arquivado, autoria.em)
            val corpo = Json.encodeToJsonElement(InsumoParaEnvio.serializer(), InsumoParaEnvio.de(insumo, Id(linha.unidadeId))).jsonObject
            auditoria.registrar(
                entidade = Entidade.INSUMO,
                registroId = id,
                tipo = TipoDeAlteracao.ATUALIZACAO,
                acao = AcaoDeTrilha.ALTERACAO,
                descricao = if (arquivado) "Insumo arquivado: ${insumo.nome}" else "Insumo desarquivado: ${insumo.nome}",
                corpo = kotlinx.serialization.json.JsonObject(corpo + ("arquivado" to kotlinx.serialization.json.JsonPrimitive(arquivado))).toString(),
                autoria = autoria,
                unidadeId = Id(linha.unidadeId),
                valorAnterior = (!arquivado).toString(),
                valorNovo = arquivado.toString(),
                versaoBase = linha.versaoNoServidor
            )
            ResultadoDoInsumo.Salvo(insumo)
        }
    }

    /** Arquiva ou desarquiva uma versão de ficha. A ficha continua legível no histórico. */
    suspend fun arquivarFicha(id: Id, arquivado: Boolean, autoria: Autoria, perfil: Perfil): ResultadoDaFicha {
        if (!permissaoDeEscrita.permiteCadastroTecnico() || !perfil.veCusto) return ResultadoDaFicha.SemPermissao
        return banco.withTransaction {
            val linha = cadastroDao.fichaAgora(id.valor)
                ?: return@withTransaction ResultadoDaFicha.Invalida(listOf("Esta ficha não está mais disponível nesta unidade."))
            val ficha = linha.paraDominio()
            if (linha.arquivado == arquivado) return@withTransaction ResultadoDaFicha.Salva(ficha)
            cadastroDao.arquivarFicha(id.valor, arquivado)
            val corpo = Json.encodeToJsonElement(FichaParaEnvio.serializer(), FichaParaEnvio.de(ficha)).jsonObject
            auditoria.registrar(
                entidade = Entidade.FICHA_TECNICA,
                registroId = id,
                tipo = TipoDeAlteracao.ATUALIZACAO,
                acao = AcaoDeTrilha.ALTERACAO,
                descricao = if (arquivado) "Ficha técnica arquivada: ${ficha.nome}" else "Ficha técnica desarquivada: ${ficha.nome}",
                corpo = kotlinx.serialization.json.JsonObject(corpo + ("arquivado" to kotlinx.serialization.json.JsonPrimitive(arquivado))).toString(),
                autoria = autoria,
                unidadeId = Id(linha.unidadeId),
                valorAnterior = (!arquivado).toString(),
                valorNovo = arquivado.toString(),
                versaoBase = linha.versaoNoServidor
            )
            ResultadoDaFicha.Salva(ficha)
        }
    }

    /**
     * Ficha com custo e composição já resolvidos.
     *
     * Combina a ficha com os insumos porque o custo por porção muda quando o
     * preço do insumo muda, sem ninguém tocar na ficha. É a amarração que o site
     * promete: mudou um ingrediente, o custo e o rótulo se atualizam.
     */
    fun fichaCalculada(fichaId: Id, unidadeId: Id): Flow<FichaCalculada?> = combine(
        cadastroDao.ficha(fichaId.valor),
        cadastroDao.insumosDaUnidade(unidadeId.valor)
    ) { ficha, insumos ->
        ficha?.let {
            FichaCalculada(
                it.paraDominio(),
                insumos.map { linha -> linha.paraDominio() }.associateBy { insumo -> insumo.id }
            )
        }
    }

    suspend fun fichaCalculadaAgora(fichaId: Id, unidadeId: Id): FichaCalculada? {
        val ficha = cadastroDao.fichaAgora(fichaId.valor) ?: return null
        val insumos = cadastroDao.insumosAgora(unidadeId.valor)
            .map { it.paraDominio() }
            .associateBy { it.id }
        return FichaCalculada(ficha.paraDominio(), insumos)
    }

    // ── Resumo da unidade ─────────────────────────────────────────────────

    /**
     * O resumo que abre o aplicativo.
     *
     * Reúne cinco consultas locais e devolve a fila de ações. Fica aqui e não na
     * tela porque a mesma composição alimenta a notificação matinal e o widget —
     * e as três precisam concordar sobre o que é urgente.
     */
    suspend fun resumoDaUnidade(
        unidadeId: Id,
        nomeDaUnidade: String,
        agora: LocalDateTime = LocalDateTime.now()
    ): ResumoDaUnidade {
        val hoje = agora.toLocalDate()
        val lotes = loteDao.ativosAgora(unidadeId.valor).map { it.paraDominio() }
        val equipamentos = cadastroDao.equipamentosAgora(unidadeId.valor).map { it.paraDominio() }
        val medicoes = temperaturaDao.doPeriodoAgora(
            unidadeId.valor,
            hoje.atStartOfDay(fuso).toInstant(),
            hoje.atTime(LocalTime.MAX).atZone(fuso).toInstant()
        ).map { it.paraDominio() }
        val apontamentos = visitaDao.abertasAgora(unidadeId.valor).map { it.paraDominio() }
        val documentos = cadastroDao.documentosAgora(unidadeId.valor).map { it.paraDominio() }

        val ultimoScore = visitaDao.ultimaEncerrada(unidadeId.valor)?.let { ultima ->
            val roteiro = cadastroDao.roteiro(ultima.roteiroId)?.paraDominio() ?: return@let null
            val respostas = visitaDao.respostasAgora(ultima.id)
                .associate { Id(it.itemId) to it.paraDominio() }
            ScoreDeConformidade.de(ultima.paraDominio(respostas = respostas), roteiro)
        }

        return ResumoDaUnidade.montar(
            unidadeId = unidadeId,
            nomeDaUnidade = nomeDaUnidade,
            lotes = lotes,
            equipamentos = equipamentos,
            medicoesDeHoje = medicoes,
            naoConformidadesAbertas = apontamentos,
            documentos = documentos,
            ultimoScore = ultimoScore,
            agora = agora
        )
    }

    // ── Documentos da unidade ─────────────────────────────────────────────

    /**
     * Pasta da unidade, ordenada por urgência.
     *
     * A ordenação e o filtro de versões substituídas ficam no núcleo, não aqui:
     * a mesma pasta é montada no iOS, e uma ordem diferente entre os dois
     * aplicativos faria a mesma unidade parecer duas.
     */
    fun pastaDeDocumentos(unidadeId: Id, hoje: LocalDate = LocalDate.now()): Flow<List<DocumentoNaLista>> =
        documentos(unidadeId).map { PastaDaUnidade.montar(it, hoje) }

    /**
     * Dossiê de inspeção do período.
     *
     * É o documento que o site promete entregar "em um clique" quando a
     * fiscalização chega. Conta registros por seção e devolve o que faltou:
     * dossiê com lacuna é pior que dossiê curto, porque a lacuna aparece na
     * inspeção de qualquer forma.
     */
    suspend fun dossie(
        unidadeId: Id,
        nomeDaUnidade: String,
        de: LocalDate,
        ate: LocalDate,
        geradoPor: String,
        agora: Instant = Instant.now()
    ): DossieDeInspecao = dossieExportavel(unidadeId, nomeDaUnidade, de, ate, geradoPor, agora).resumo

    /** Monta o conteúdo exportável somente com registros locais existentes. */
    suspend fun dossieExportavel(
        unidadeId: Id,
        nomeDaUnidade: String,
        de: LocalDate,
        ate: LocalDate,
        geradoPor: String,
        agora: Instant = Instant.now()
    ): DossieExportavel {
        require(!ate.isBefore(de)) { "O fim do período precisa ser igual ou posterior ao início." }
        val inicioLocal = de.atStartOfDay()
        val fimLocal = ate.plusDays(1).atStartOfDay().minusNanos(1)
        val inicio = inicioLocal.atZone(fuso).toInstant()
        val fim = fimLocal.atZone(fuso).toInstant()

        val lotesManipulados = loteDao.doPeriodoAgora(unidadeId.valor, inicioLocal, fimLocal)
        val lotesBaixados = loteDao.baixadosNoPeriodo(unidadeId.valor, inicio, fim)
        val medicoes = temperaturaDao.doPeriodoAgora(unidadeId.valor, inicio, fim)
        val visitas = visitaDao.encerradasNoPeriodo(unidadeId.valor, inicio, fim)
        val idsVisitas = visitas.map { it.id }
        val respostas = idsVisitas.chunked(500).flatMap { visitaDao.respostasDasVisitas(it) }
        val respostasPorVisita = respostas.groupBy { it.visitaId }
        val apontamentos = visitaDao.doDossie(unidadeId.valor, inicio, fim)
        val documentosBrutos = cadastroDao.documentosAgora(unidadeId.valor)
        val documentos = documentosBrutos.map { it.paraDominio() }
        val documentosVigentes = PastaDaUnidade.montar(documentos, ate)
        val resfriamentos = temperaturaDao.doDossie(unidadeId.valor, inicio, fim)
        val movimentos = loteDao.movimentosDaUnidadeNoPeriodo(unidadeId.valor, inicio, fim)
        val idsDeLotesMovidos = movimentos.map { it.loteId }.distinct()
        val lotesMovidos = idsDeLotesMovidos.chunked(500).flatMap { loteDao.porIds(it) }
        val lotesPorId = (lotesManipulados + lotesBaixados + lotesMovidos).associateBy { it.id }
        val eventosBrutos = sincronizacaoDao.trilhaDaUnidadeAgora(unidadeId.valor, inicio, fim)
        val eventos = eventosBrutos.mapNotNull { it.paraEventoDeTrilha() }

        val fmtDataHora: (Instant) -> String = { it.atZone(fuso).format(DATA_HORA) }
        val fmtData: (LocalDate) -> String = { it.format(DATA) }
        val secoes = listOf(
            SecaoDoDossieExportavel("Etiquetas de manipulado", lotesManipulados.size, lotesManipulados.map { lote ->
                ItemDoDossieExportavel(
                    "${lote.nomeDoProduto} · lote ${lote.codigo}",
                    listOfNotNull(
                        "Manipulado: ${lote.manipuladoEm.format(DATA_HORA_LOCAL)} · validade: ${lote.venceEm.format(DATA_HORA_LOCAL)}",
                        "Quantidade: ${lote.quantidade} ${lote.unidadeDeMedida} · conservação: ${lote.conservacao}",
                        lote.nomeDoLocal?.let { "Local: $it" },
                        "Responsável: ${lote.autorNome}${lote.autorRegistro?.let { " · $it" }.orEmpty()}",
                        "Etiquetas impressas registradas: ${lote.etiquetasImpressas}"
                    )
                )
            }),
            SecaoDoDossieExportavel("Baixas de lote", lotesBaixados.size, lotesBaixados.map { lote ->
                ItemDoDossieExportavel(
                    "${lote.nomeDoProduto} · lote ${lote.codigo}",
                    listOfNotNull(
                        "Registrada em: ${fmtDataHora(lote.baixaEm!!)}",
                        lote.baixaMotivo?.let { motivo -> "Motivo: ${runCatching { MotivoDeBaixa.valueOf(motivo).rotulo }.getOrDefault(motivo)}" },
                        lote.baixaQuantidade?.let { "Quantidade: $it ${lote.unidadeDeMedida}" },
                        lote.baixaObservacao?.takeIf(String::isNotBlank)?.let { "Observação: $it" },
                        lote.baixaCustoEstimado?.let {
                            "Custo estimado registrado: ${java.text.NumberFormat.getCurrencyInstance(Locale.forLanguageTag("pt-BR")).format(it / 100.0)}"
                        },
                        "Responsável: ${lote.autorNome}"
                    )
                )
            }),
            SecaoDoDossieExportavel("Medições de temperatura", medicoes.size, medicoes.map { medicao ->
                ItemDoDossieExportavel(
                    "${medicao.nomeDoEquipamento} · ${"%.1f".format(Locale.forLanguageTag("pt-BR"), medicao.leitura)} °C",
                    listOfNotNull(
                        "Data e hora: ${fmtDataHora(medicao.em)} · turno: ${medicao.turno}",
                        "Faixa registrada: ${medicao.minimo?.let { "$it °C" } ?: "sem mínimo"} a ${medicao.maximo?.let { "$it °C" } ?: "sem máximo"}",
                        "Responsável: ${medicao.autorNome}${medicao.autorRegistro?.let { " · $it" }.orEmpty()}",
                        medicao.acaoCorretiva?.let { "Ação corretiva registrada (${fmtDataHora(medicao.acaoCorretivaEm ?: medicao.em)}): $it" }
                    )
                )
            }),
            SecaoDoDossieExportavel("Visitas técnicas encerradas", visitas.size, visitas.map { visita ->
                val roteiro = cadastroDao.roteiro(visita.roteiroId)?.paraDominio()
                val mapaRespostas = respostasPorVisita[visita.id].orEmpty().associateBy { it.itemId }
                val detalhes = mutableListOf(
                    "Encerrada em: ${fmtDataHora(visita.encerradaEm ?: visita.iniciadaEm)} · roteiro: ${visita.nomeDoRoteiro}",
                    "Iniciada em: ${fmtDataHora(visita.iniciadaEm)} · responsável pela visita: ${cadastroDao.profissional(visita.donoId)?.nome ?: "não identificado no cadastro local"}"
                )
                if (roteiro == null) {
                    detalhes += "Roteiro não disponível no cadastro local; respostas armazenadas: ${mapaRespostas.size}."
                } else {
                    (roteiro.itens.sortedBy { it.ordem } + visita.itensExtras().sortedBy { it.ordem }).forEach { item ->
                        val resposta = mapaRespostas[item.id.valor]
                        val valor = resposta?.resposta?.let { bruto ->
                            runCatching { RespostaDeItem.valueOf(bruto).rotulo }.getOrDefault(bruto) +
                                RespostaTipada.rotuloDoValor(item, resposta?.valor)?.let { " ($it)" }.orEmpty()
                        } ?: "Sem resposta registrada"
                        detalhes += "${item.titulo} · ${item.texto}: $valor${resposta?.comentario?.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty()}"
                    }
                }
                detalhes += "Respostas registradas: ${mapaRespostas.size}"
                visita.assinaturaNome?.let { detalhes += "Recebimento registrado: $it${visita.assinaturaCargo?.let { cargo -> " · $cargo" }.orEmpty()}" }
                visita.assinaturaEm?.let { detalhes += "Assinatura coletada em: ${fmtDataHora(it)}" }
                ItemDoDossieExportavel("Visita ${visita.id.take(8)}", detalhes)
            }),
            SecaoDoDossieExportavel("Não conformidades", apontamentos.size, apontamentos.map { nc ->
                val situacao = if (nc.fechadaEm == null) "Em aberto" else "Encerrada em ${fmtDataHora(nc.fechadaEm)}"
                ItemDoDossieExportavel(
                    nc.descricao,
                    listOfNotNull(
                        "Situação: $situacao · gravidade: ${runCatching { Gravidade.valueOf(nc.gravidade).rotulo }.getOrDefault(nc.gravidade)}",
                        "Prazo registrado: ${fmtData(nc.prazo)} · responsável: ${nc.responsavel}",
                        "Aberta em: ${fmtDataHora(nc.abertaEm)}"
                    )
                )
            }),
            SecaoDoDossieExportavel("Documentos vigentes", documentosVigentes.size, documentosVigentes.map { linha ->
                val doc = linha.documento
                ItemDoDossieExportavel(
                    doc.titulo,
                    listOfNotNull(
                        "Tipo: ${doc.tipo.rotulo} · versão ${doc.versao} · situação registrada: ${linha.situacao.rotulo}",
                        "Emitido em: ${fmtData(doc.emitidoEm)}${doc.venceEm?.let { " · vence em: ${fmtData(it)}" } ?: " · sem validade cadastrada"}",
                        "Versões anteriores no cadastro: ${linha.versoesAnteriores}"
                    )
                )
            }),
            SecaoDoDossieExportavel("Processos de resfriamento", resfriamentos.size, resfriamentos.map { processo ->
                val leituras = runCatching {
                    Json.decodeFromString<List<LeituraDoDossie>>(processo.leiturasJson)
                }.getOrNull()
                ItemDoDossieExportavel(
                    "${processo.nomeDoProduto}${processo.codigoDoLote?.let { " · lote $it" }.orEmpty()}",
                    listOfNotNull(
                        "Iniciado em: ${fmtDataHora(processo.iniciadoEm)} · por ${processo.autorNome}",
                        "Temperatura inicial: ${processo.temperaturaInicial} °C · alvo registrado: ${processo.temperaturaAlvo} °C · limite: ${processo.limiteEmHoras} h",
                        processo.concluidoEm?.let { "Concluído em: ${fmtDataHora(it)}" } ?: "Sem conclusão registrada",
                        leituras?.let { "Leituras armazenadas: ${it.size}" }
                            ?: "As leituras não puderam ser interpretadas a partir do registro local."
                    ) + leituras.orEmpty().map { leitura ->
                        "Leitura: ${fmtDataHora(Instant.ofEpochMilli(leitura.emMillis))} · ${leitura.temperatura} °C"
                    }
                )
            }),
            SecaoDoDossieExportavel("Movimentações dos lotes", movimentos.size, movimentos.map { movimento ->
                val nomeDoLote = lotesPorId[movimento.loteId]?.let { "${it.nomeDoProduto} · lote ${it.codigo}" }
                    ?: "Lote ${movimento.loteId.take(8)}"
                ItemDoDossieExportavel(
                    "$nomeDoLote · " +
                        runCatching { br.com.saniflow.core.modelo.TipoDeMovimento.valueOf(movimento.tipo).rotulo }
                            .getOrDefault(movimento.tipo),
                    listOfNotNull(
                        "${fmtDataHora(movimento.em)} · lote ${movimento.loteId}",
                        movimento.detalhe?.let { "Detalhe: $it" },
                        movimento.temperatura?.let { "Temperatura registrada: $it °C" },
                        "Responsável: ${movimento.autorNome}",
                        if (movimento.latitude != null && movimento.longitude != null) {
                            "Localização registrada: ${Coordenada(movimento.latitude, movimento.longitude).rotulo()}"
                        } else null
                    )
                )
            }),
            SecaoDoDossieExportavel("Trilha de auditoria", eventos.size, eventos.map { evento ->
                ItemDoDossieExportavel(
                    "${evento.acao.rotulo} · ${evento.entidade}",
                    listOfNotNull(
                        "${fmtDataHora(evento.registradoEm)} · ${evento.autoria.nome}${evento.autoria.registroProfissional?.let { " · $it" }.orEmpty()}",
                        "Registro: ${evento.registroId.valor} · ${evento.descricao}",
                        evento.valorAnterior?.let { "Valor anterior: $it" },
                        evento.valorNovo?.let { "Valor registrado: $it" },
                        evento.corrigeEvento?.let { "Correção relacionada ao evento: ${it.valor}" },
                        evento.autoria.onde?.let { "Localização registrada: ${it.rotulo()}" }
                    )
                )
            })
        )

        val resumo = DossieDeInspecao(
            unidadeId = unidadeId,
            nomeDaUnidade = nomeDaUnidade,
            de = de,
            ate = ate,
            geradoEm = agora,
            geradoPor = geradoPor,
            secoes = secoes.map { SecaoDoDossie(it.nome, it.quantidade) },
            trilha = eventos
        )
        val alertas = buildList {
            lotesManipulados.filter { it.baixaEm == null && it.venceEm.toLocalDate().isBefore(ate) }.forEach {
                add(AlertaDoDossieExportavel(NivelDeAlertaDoDossie.ATENCAO, "Lote com validade anterior ao fim do período", "${it.nomeDoProduto} · lote ${it.codigo} · validade ${it.venceEm.format(DATA_HORA_LOCAL)}; não há baixa registrada."))
            }
            medicoes.filter { m ->
                (m.minimo != null && m.leitura < m.minimo) || (m.maximo != null && m.leitura > m.maximo)
            }.filter { it.acaoCorretiva.isNullOrBlank() }.forEach {
                add(AlertaDoDossieExportavel(NivelDeAlertaDoDossie.ATENCAO, "Medição fora da faixa sem ação corretiva local", "${it.nomeDoEquipamento} · ${it.leitura} °C · ${fmtDataHora(it.em)}"))
            }
            apontamentos.filter { it.fechadaEm == null && it.prazo.isBefore(LocalDate.now(fuso)) }.forEach {
                add(AlertaDoDossieExportavel(NivelDeAlertaDoDossie.ATENCAO, "Não conformidade com prazo passado e ainda aberta", "${it.descricao} · prazo ${fmtData(it.prazo)} · ${it.responsavel}"))
            }
            documentosVigentes.filter { it.situacao.exigeAcao }.forEach {
                add(AlertaDoDossieExportavel(NivelDeAlertaDoDossie.ATENCAO, "Documento requer atenção", "${it.documento.titulo} · ${it.situacao.rotulo}${it.documento.venceEm?.let { data -> " · vencimento ${fmtData(data)}" }.orEmpty()}"))
            }
            if (isEmpty()) add(AlertaDoDossieExportavel(NivelDeAlertaDoDossie.INFORMATIVO, "Nenhum alerta calculado", "As verificações consideram somente os registros locais disponíveis neste recorte e os documentos atuais cadastrados."))
        }

        val idsAnexos = buildSet {
            respostas.flatMapTo(this) { it.anexos }
            apontamentos.flatMapTo(this) { it.anexos }
            documentosBrutos.mapNotNullTo(this) { it.anexoId }
        }.toList()
        val anexosPorId = idsAnexos.chunked(500).flatMap { anexoDao.buscar(it) }.associateBy { it.id }
        val evidencias = buildList {
            idsAnexos.forEach { id ->
                val anexo = anexosPorId[id]
                add(EvidenciaDoDossie("Anexo ${id.take(8)}", anexo?.caminhoLocal?.takeIf { File(it).isFile }, anexo?.tipo))
            }
            visitas.forEach { visita ->
                visita.assinaturaArquivo?.let { caminho ->
                    add(EvidenciaDoDossie("Assinatura de recebimento · visita ${visita.id.take(8)}", caminho.takeIf { File(it).isFile }, "image/png"))
                }
            }
        }

        return DossieExportavel(resumo, secoes, alertas, evidencias)
    }

    suspend fun registrarExportacaoDoDossie(unidadeId: Id, autoria: Autoria, periodo: String) {
        auditoria.apenasTrilha(
            entidade = Entidade.UNIDADE,
            registroId = unidadeId,
            acao = AcaoDeTrilha.EXPORTACAO,
            descricao = "Dossiê PDF exportado · $periodo",
            autoria = autoria,
            unidadeId = unidadeId,
            valorNovo = periodo
        )
    }

    @kotlinx.serialization.Serializable
    private data class LeituraDoDossie(val emMillis: Long, val temperatura: Double)

    private fun br.com.saniflow.dados.local.EventoDeTrilhaEntidade.paraEventoDeTrilha(): EventoDeTrilha? = runCatching {
        EventoDeTrilha(
            id = Id(id),
            entidade = Entidade.valueOf(entidade),
            registroId = Id(registroId),
            acao = AcaoDeTrilha.valueOf(acao),
            descricao = descricao,
            autoria = Autoria(
                profissionalId = Id(autorId),
                nome = autorNome,
                registroProfissional = autorRegistro,
                em = registradoEm,
                onde = if (latitude != null && longitude != null) Coordenada(latitude, longitude) else null
            ),
            valorAnterior = valorAnterior,
            valorNovo = valorNovo,
            corrigeEvento = corrigeEvento?.let(::Id),
            registradoEm = registradoEm
        )
    }.getOrNull()

    // ── Comparativo entre visitas ─────────────────────────────────────────

    /**
     * As duas últimas visitas encerradas, comparadas.
     *
     * Devolve `null` quando não há nenhuma visita encerrada — e não um
     * comparativo vazio, que a tela teria de tratar como se fosse resultado.
     */
    suspend fun comparativoDaUnidade(unidadeId: Id): ComparativoDeVisitas? {
        val encerradas = visitaDao.encerradasAgora(unidadeId.valor, limite = LIMITE_DA_LINHAGEM)
        val ultima = encerradas.firstOrNull() ?: return null
        val roteiro = cadastroDao.roteiro(ultima.roteiroId)?.paraDominio() ?: return null
        // A visita anterior é a da mesma linhagem do modelo: comparar a RDC 216
        // com um roteiro de abertura de cozinha daria variação que não existiu.
        val todos = cadastroDao.roteirosAgora().mapNotNull { it.paraDominio() }
        val raiz = ModelosDeVisita.raiz(roteiro.id, todos)
        val anterior = encerradas.drop(1).firstOrNull { ModelosDeVisita.raiz(Id(it.roteiroId), todos) == raiz }
        val roteiroAnterior = anterior?.let { linha -> todos.firstOrNull { it.id.valor == linha.roteiroId } }

        suspend fun completa(entidade: br.com.saniflow.dados.local.VisitaEntidade) =
            entidade.paraDominio(
                respostas = visitaDao.respostasAgora(entidade.id)
                    .associate { Id(it.itemId) to it.paraDominio() }
            )

        return Comparativo.entre(
            anterior = roteiroAnterior?.let { anterior?.let { completa(it) } },
            roteiroAnterior = roteiroAnterior,
            atual = completa(ultima),
            roteiro = roteiro,
            fuso = fuso
        )
    }

    /**
     * Série de conformidade das últimas visitas encerradas.
     *
     * É o gráfico de seis pontos do painel. Vem da mesma função que o
     * comparativo usa para pontuar uma visita, então o último ponto da série e o
     * número grande da tela nunca discordam.
     */
    suspend fun serieDeConformidade(unidadeId: Id): List<PontoDeConformidade> {
        val encerradas = visitaDao.encerradasAgora(unidadeId.valor, limite = LIMITE_DA_LINHAGEM)
        if (encerradas.isEmpty()) return emptyList()
        // Cada visita é pontuada pelo modelo que usou, e só entra a linhagem da
        // visita mais recente: notas de modelos diferentes não formam série.
        val todos = cadastroDao.roteirosAgora().mapNotNull { it.paraDominio() }
        val porId = todos.associateBy { it.id }
        val raiz = ModelosDeVisita.raiz(Id(encerradas.first().roteiroId), todos)
        val daLinhagem = encerradas
            .filter { ModelosDeVisita.raiz(Id(it.roteiroId), todos) == raiz }
            .take(Comparativo.PONTOS_NO_GRAFICO)

        return Comparativo.serie(
            visitas = daLinhagem.map { entidade ->
                entidade.paraDominio(
                    respostas = visitaDao.respostasAgora(entidade.id)
                        .associate { Id(it.itemId) to it.paraDominio() }
                )
            },
            roteiroDe = { visita -> porId[visita.roteiroId] },
            fuso = fuso
        )
    }

    // ── Escrita de cadastro ───────────────────────────────────────────────

    /** O que a tela de produto recebe de volta. */
    sealed interface ResultadoDoProduto {
        data class Salvo(val produto: Produto) : ResultadoDoProduto
        data object SemPermissao : ResultadoDoProduto
        data class Invalido(val mensagens: List<String>) : ResultadoDoProduto
    }

    /**
     * Cria ou altera um produto.
     *
     * A validação roda de novo aqui, mesmo a tela já tendo validado. A tela
     * protege a pessoa de errar; o repositório protege o banco de receber o que
     * outro caminho — um teste, uma tela futura, uma sincronização mal formada —
     * mandaria sem passar por ela.
     *
     * O produto entra marcado como pendente: foi criado no aparelho e ainda não
     * existe no servidor. É a fila de saída que o leva, na ordem certa, antes dos
     * lotes que dependem dele.
     */
    suspend fun salvarProduto(
        rascunho: RascunhoDeProduto,
        autoria: Autoria,
        perfil: Perfil,
        em: Instant = Instant.now()
    ): ResultadoDoProduto {
        if (permissaoDeEscrita.bloqueiaEscrita() || !perfil.cadastraProduto) {
            return ResultadoDoProduto.SemPermissao
        }
        // A cozinha cadastra só na unidade em que tem Validades, como no servidor (`can_write_unit`).
        if (runCatching { permissaoDeEscrita.exigirModulo(rascunho.unidadeId, "validades") }.isFailure) {
            return ResultadoDoProduto.SemPermissao
        }

        val erros = ValidacaoDeProduto.validar(rascunho)
        if (erros.isNotEmpty()) return ResultadoDoProduto.Invalido(erros.map { it.mensagem })

        val produto = ValidacaoDeProduto.converter(rascunho)
            ?: return ResultadoDoProduto.Invalido(listOf("Não foi possível montar o produto."))

        val anterior = rascunho.id?.let { cadastroDao.produto(it.valor)?.paraDominio() }
        cadastroDao.salvarProdutos(listOf(produto.paraEntidade(em = em, pendente = true)))

        val corpo = Json.encodeToString(ProdutoParaEnvio.de(produto))
        auditoria.registrar(
            entidade = Entidade.PRODUTO,
            registroId = produto.id,
            tipo = if (anterior == null) TipoDeAlteracao.CRIACAO else TipoDeAlteracao.ATUALIZACAO,
            acao = if (anterior == null) AcaoDeTrilha.CRIACAO else AcaoDeTrilha.ALTERACAO,
            descricao = if (anterior == null) {
                "Produto criado: ${produto.nome}"
            } else {
                "Produto alterado: ${produto.nome}"
            },
            corpo = corpo,
            autoria = autoria,
            unidadeId = produto.unidadeId,
            valorAnterior = anterior?.let { descrever(it) },
            valorNovo = descrever(produto)
        )

        return ResultadoDoProduto.Salvo(produto)
    }

    /** O que a tela de insumo recebe de volta. */
    sealed interface ResultadoDoInsumo {
        data class Salvo(val insumo: Insumo) : ResultadoDoInsumo
        data object SemPermissao : ResultadoDoInsumo
        data class Invalido(val mensagens: List<String>) : ResultadoDoInsumo
    }

    /** Grava o cadastro nutricional e de custo primeiro no aparelho, com trilha e outbox. */
    suspend fun salvarInsumo(
        rascunho: RascunhoDeInsumo,
        autoria: Autoria,
        perfil: Perfil,
        em: Instant = Instant.now()
    ): ResultadoDoInsumo {
        if (!permissaoDeEscrita.permiteCadastroTecnico() || !perfil.veCusto) {
            return ResultadoDoInsumo.SemPermissao
        }

        val erros = ValidacaoDeInsumo.validar(rascunho)
        if (erros.isNotEmpty()) return ResultadoDoInsumo.Invalido(erros.map { it.mensagem })

        val insumo = ValidacaoDeInsumo.converter(rascunho)
            ?: return ResultadoDoInsumo.Invalido(listOf("Não foi possível montar o insumo."))
        val anterior = rascunho.id?.let { cadastroDao.insumo(it.valor) }
        if (rascunho.id != null && anterior == null) {
            return ResultadoDoInsumo.Invalido(listOf("Este insumo não está mais disponível nesta unidade. Atualize a lista e tente novamente."))
        }

        cadastroDao.salvarInsumos(
            listOf(insumo.paraEntidade(
                unidadeId = rascunho.unidadeId,
                em = em,
                pendente = true,
                versaoNoServidor = anterior?.versaoNoServidor
            ).copy(arquivado = anterior?.arquivado ?: false))
        )

        val corpo = Json.encodeToString(InsumoParaEnvio.de(insumo, rascunho.unidadeId))
        val descricao = "${insumo.nome} · ${insumo.preco.rotulo()}"
        auditoria.registrar(
            entidade = Entidade.INSUMO,
            registroId = insumo.id,
            tipo = if (anterior == null) TipoDeAlteracao.CRIACAO else TipoDeAlteracao.ATUALIZACAO,
            acao = if (anterior == null) AcaoDeTrilha.CRIACAO else AcaoDeTrilha.ALTERACAO,
            descricao = if (anterior == null) "Insumo criado: $descricao" else "Insumo alterado: $descricao",
            corpo = corpo,
            autoria = autoria,
            unidadeId = rascunho.unidadeId,
            valorAnterior = anterior?.let { "${it.nome} · ${br.com.saniflow.core.modelo.Dinheiro(it.precoCentavos).formatado()}" },
            valorNovo = descricao,
            versaoBase = anterior?.versaoNoServidor ?: if (anterior == null) 0 else null
        )

        return ResultadoDoInsumo.Salvo(insumo)
    }

    sealed interface ResultadoDaFicha {
        data class Salva(val ficha: FichaTecnica) : ResultadoDaFicha
        data object SemPermissao : ResultadoDaFicha
        data class Invalida(val mensagens: List<String>) : ResultadoDaFicha
    }

    /** Cria uma versão de ficha a partir dos insumos da unidade atual. */
    suspend fun salvarFicha(
        rascunho: RascunhoDeFichaTecnica,
        autoria: Autoria,
        perfil: Perfil,
        em: Instant = Instant.now()
    ): ResultadoDaFicha {
        if (!permissaoDeEscrita.permiteCadastroTecnico() || !perfil.veCusto) {
            return ResultadoDaFicha.SemPermissao
        }

        val erros = ValidacaoDeFichaTecnica.validar(rascunho)
        if (erros.isNotEmpty()) return ResultadoDaFicha.Invalida(erros.map { it.mensagem })

        rascunho.substituiVersao?.let { origemId ->
            val origem = cadastroDao.ficha(origemId.valor).first()
            if (origem == null || origem.unidadeId != rascunho.unidadeId.valor ||
                origem.versao.toLong() + 1L != rascunho.versao.toLong()
            ) {
                return ResultadoDaFicha.Invalida(listOf("A versão anterior não está disponível ou não corresponde à revisão informada."))
            }
        }

        val insumosDaUnidade = cadastroDao.insumosAgora(rascunho.unidadeId.valor)
            .map { it.paraDominio() }
            .associateBy { it.id }
        val errosDosInsumos = ValidacaoDeFichaTecnica.validar(rascunho, insumosDaUnidade)
        if (errosDosInsumos.isNotEmpty()) return ResultadoDaFicha.Invalida(errosDosInsumos.map { it.mensagem })
        val ficha = ValidacaoDeFichaTecnica.converter(rascunho, insumosDaUnidade)
            ?: return ResultadoDaFicha.Invalida(listOf("Um ou mais insumos não estão disponíveis nesta unidade."))

        rascunho.produtoId?.let { produtoId ->
            val produto = cadastroDao.produto(produtoId.valor)
            if (produto == null || produto.unidadeId != rascunho.unidadeId.valor) {
                return ResultadoDaFicha.Invalida(listOf("O produto relacionado não está disponível nesta unidade."))
            }
        }

        val corpo = Json.encodeToString(FichaParaEnvio.de(ficha))
        banco.withTransaction {
            cadastroDao.salvarFichas(listOf(ficha.paraEntidade(em, pendente = true)))
            cadastroDao.atualizarVinculosDasFichas()
            auditoria.registrar(
                entidade = Entidade.FICHA_TECNICA,
                registroId = ficha.id,
                tipo = TipoDeAlteracao.CRIACAO,
                acao = AcaoDeTrilha.CRIACAO,
                descricao = "Ficha técnica criada: ${ficha.nome} · versão ${ficha.versao}",
                corpo = corpo,
                autoria = autoria,
                unidadeId = ficha.unidadeId,
                valorNovo = "${ficha.porcoes} porções · ${ficha.rendimento.rotulo()} · ${ficha.ingredientes.size} ingredientes",
                versaoBase = 0
            )
        }
        return ResultadoDaFicha.Salva(ficha)
    }

    /**
     * Como o produto aparece na trilha.
     *
     * Texto, e não JSON: quem lê a trilha numa inspeção precisa entender o que
     * mudou sem abrir um editor. `Resfriado 5 dias · Congelado 90 dias` responde
     * a pergunta; um objeto serializado não.
     */
    private fun descrever(produto: Produto): String =
        produto.conservacoesDisponiveis.joinToString(" · ") { conservacao ->
            "${conservacao.rotulo} ${produto.regraPara(conservacao)?.rotulo().orEmpty()}"
        }.ifBlank { produto.nome }

    @Serializable
    private data class ProdutoParaEnvio(
        val id: String,
        val unidadeId: String,
        val nome: String,
        val categoria: String?,
        val ativo: Boolean,
        val regras: Map<String, RegraParaEnvio>
    ) {
        companion object {
            fun de(produto: Produto) = ProdutoParaEnvio(
                id = produto.id.valor,
                unidadeId = produto.unidadeId.valor,
                nome = produto.nome,
                categoria = produto.categoria,
                ativo = produto.ativo,
                regras = produto.regras.entries.associate { (conservacao, regra) ->
                    conservacao.name to RegraParaEnvio(
                        quantidade = regra.quantidade,
                        unidade = regra.unidade.name,
                        base = regra.base.name,
                        observacao = regra.observacao
                    )
                }
            )
        }
    }

    @Serializable
    private data class RegraParaEnvio(
        val quantidade: Int,
        val unidade: String,
        val base: String,
        val observacao: String?
    )

    @Serializable
    internal data class InsumoParaEnvio(
        val id: String,
        val unidadeId: String,
        val nome: String,
        val precoCentavos: Long,
        val precoPorQuantidade: Double,
        val precoPorUnidade: String,
        val composicaoPor100: ComposicaoJson,
        val densidade: Double,
        val alergenicos: List<String>,
        val podeConter: List<String>,
        val origemDaComposicao: String,
        val referenciaDaComposicao: String?,
        val transgenico: Boolean
    ) {
        companion object {
            fun de(insumo: Insumo, unidadeId: Id) = InsumoParaEnvio(
                id = insumo.id.valor,
                unidadeId = unidadeId.valor,
                nome = insumo.nome,
                precoCentavos = insumo.preco.valor.centavos,
                precoPorQuantidade = insumo.preco.por.valor,
                precoPorUnidade = insumo.preco.por.unidade.name,
                composicaoPor100 = insumo.composicaoPor100.paraJson(),
                densidade = insumo.densidade,
                alergenicos = insumo.alergenicos.map { it.name }.sorted(),
                podeConter = insumo.podeConter.map { it.name }.sorted(),
                origemDaComposicao = insumo.origemDaComposicao.name,
                referenciaDaComposicao = insumo.referenciaDaComposicao,
                transgenico = insumo.transgenico
            )
        }
    }

    @Serializable
    internal data class RendimentoParaEnvio(val valor: Double, val unidade: String)

    @Serializable
    internal data class FichaParaEnvio(
        val id: String,
        val unidadeId: String,
        val nome: String,
        val produtoId: String?,
        val tipo: String?,
        val versao: Int,
        val porcoes: Int,
        val rendimento: RendimentoParaEnvio,
        val tempoDePreparoEmMinutos: Int?,
        val conservacao: String,
        val validadeEmDias: Int?,
        val ingredientes: List<IngredienteJson>,
        val modoDePreparo: List<PassoJson>,
        val utensilios: List<String>,
        val substituiVersao: String?
    ) {
        companion object {
            fun de(ficha: FichaTecnica) = FichaParaEnvio(
                id = ficha.id.valor,
                unidadeId = ficha.unidadeId.valor,
                nome = ficha.nome,
                produtoId = ficha.produtoId?.valor,
                tipo = ficha.tipo,
                versao = ficha.versao,
                porcoes = ficha.porcoes,
                rendimento = RendimentoParaEnvio(ficha.rendimento.valor, ficha.rendimento.unidade.name),
                tempoDePreparoEmMinutos = ficha.tempoDePreparoEmMinutos,
                conservacao = ficha.conservacao.name,
                validadeEmDias = ficha.validadeEmDias,
                ingredientes = ficha.ingredientes.map {
                    IngredienteJson(
                        insumoId = it.insumoId.valor,
                        nome = it.nome,
                        quantidade = it.quantidadeBruta.valor,
                        unidade = it.quantidadeBruta.unidade.name,
                        fatorDeCorrecao = it.fatorDeCorrecao,
                        observacao = it.observacao
                    )
                },
                modoDePreparo = ficha.modoDePreparo.map {
                    PassoJson(it.ordem, it.descricao, it.pontoCritico)
                },
                utensilios = ficha.utensilios,
                substituiVersao = ficha.substituiVersao?.valor
            )
        }
    }

    private companion object {
        /** Quantas visitas encerradas se olham para achar a mesma linhagem. */
        const val LIMITE_DA_LINHAGEM = 60
        val DATA = DateTimeFormatter.ofPattern("dd/MM/yyyy", Locale.forLanguageTag("pt-BR"))
        val DATA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm", Locale.forLanguageTag("pt-BR"))
        val DATA_HORA_LOCAL = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm", Locale.forLanguageTag("pt-BR"))
    }
}
