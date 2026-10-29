package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.checklist.EncerramentoDaVisita
import br.com.saniflow.core.checklist.ModelosDeVisita
import br.com.saniflow.core.checklist.RespostaTipada
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.relatorio.BLOCO_DE_EXTRAS
import br.com.saniflow.dados.local.RoteiroJson
import br.com.saniflow.dados.local.itensExtras
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.Assinatura
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.ResultadoDaEficacia
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.SituacaoDaAcaoCorretiva
import br.com.saniflow.core.modelo.SituacaoDaVisita
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.core.relatorio.Acao5W2H
import br.com.saniflow.core.relatorio.RelatorioDeVisita
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.AnexoDao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.VisitaDao
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import androidx.room.withTransaction
import java.time.Instant
import java.time.LocalDate

/**
 * Visita técnica.
 *
 * A visita é a operação mais longa do aplicativo: dura uma hora, é preenchida
 * item a item, quase sempre sem sinal, e termina com um PDF assinado que vai
 * para o cliente. Cada resposta é gravada assim que é dada — não há botão de
 * salvar, porque um aplicativo que perde uma hora de vistoria por causa de uma
 * bateria que acabou não é usado uma segunda vez.
 */
class RepositorioDeVisitas(
    private val banco: BancoLocal,
    private val visitaDao: VisitaDao,
    private val cadastroDao: CadastroDao,
    private val anexoDao: AnexoDao,
    private val auditoria: Auditoria,
    private val permissaoDeEscrita: PermissaoDeEscrita
) {

    @Serializable
    private data class VisitaParaEnvio(
        val id: String,
        val unidadeId: String,
        val roteiroId: String,
        val donoId: String,
        val iniciadaEmMillis: Long,
        val encerradaEmMillis: Long?,
        val situacao: String,
        val score: Int?,
        val nomeDoRoteiro: String,
        val roteiroVersao: Int,
        val itensExtras: kotlinx.serialization.json.JsonArray
    )

    @Serializable
    private data class RespostaParaEnvio(
        val visitaId: String,
        val itemId: String,
        val resposta: String,
        val valor: String?,
        val comentario: String?,
        val anexos: List<String>,
        val respondidoEmMillis: Long
    )

    @Serializable
    private data class ApontamentoParaEnvio(
        val id: String,
        val visitaId: String,
        val itemId: String?,
        val descricao: String,
        val gravidade: String,
        val prazoIso: String,
        val responsavel: String,
        val anexos: List<String>
    )

    @Serializable
    private data class AcaoParaEnvio(
        val unidadeId: String,
        val acaoCorretiva: String,
        val responsavel: String,
        val prazoIso: String,
        val situacaoAcao: String,
        // 5W2H (G17): opcionais; null quando a pessoa não detalhou.
        val porQue: String? = null,
        val onde: String? = null,
        val como: String? = null,
        val custoEstimadoCentavos: Long? = null
    )

    @Serializable
    private data class ExecucaoParaEnvio(
        val unidadeId: String,
        val execucaoDescricao: String,
        val execucaoEmMillis: Long,
        val situacaoAcao: String
    )

    @Serializable
    private data class VerificacaoParaEnvio(
        val unidadeId: String,
        val resultadoEficacia: String,
        val verificacaoDescricao: String,
        val verificacaoEmMillis: Long,
        val situacaoAcao: String,
        val fechada: Boolean,
        val fechadaEmMillis: Long?
    )

    fun emAndamento(): Flow<List<Visita>> =
        visitaDao.emAndamento().map { linhas -> linhas.map { it.paraDominio() } }

    /**
     * Visitas que esta pessoa pode continuar, por unidade, com o quanto do roteiro
     * já foi respondido. Alimenta o "Continuar visita" da escolha de unidade.
     */
    fun emCursoPorUnidade(profissionalId: Id): Flow<Map<Id, br.com.saniflow.core.cadastro.VisitaEmCurso>> =
        emAndamento().map { visitas ->
            visitas.filter { it.podeEditar(profissionalId) }
                .distinctBy { it.unidadeId }
                .associate { visita ->
                    val itens = roteiro(visita.roteiroId)?.itens.orEmpty().map { it.id.valor }.toSet()
                    val respondidos = visitaDao.respostasAgora(visita.id.valor).count { it.itemId in itens }
                    visita.unidadeId to br.com.saniflow.core.cadastro.VisitaEmCurso(visita.id, respondidos, itens.size)
                }
        }

    fun daUnidade(unidadeId: Id): Flow<List<Visita>> =
        visitaDao.daUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun abertasDaUnidade(unidadeId: Id): Flow<List<NaoConformidade>> =
        visitaDao.abertasDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun todasAsNaoConformidades(unidadeId: Id): Flow<List<NaoConformidade>> =
        visitaDao.todasDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    /** Visita completa: cabeçalho, respostas e apontamentos, reunidos de três tabelas. */
    fun observar(visitaId: Id): Flow<Visita?> = combine(
        visitaDao.observar(visitaId.valor),
        visitaDao.respostas(visitaId.valor),
        visitaDao.naoConformidades(visitaId.valor),
        anexoDao.observarTodos()
    ) { cabecalho, respostas, apontamentos, arquivos ->
        val porId = arquivos.associate { it.id to it.paraDominio() }
        cabecalho?.paraDominio(
            respostas = respostas.associate { Id(it.itemId) to it.paraDominio(it.anexos.mapNotNull(porId::get)) },
            naoConformidades = apontamentos.map { it.paraDominio(it.anexos.mapNotNull(porId::get)) }
        )
    }

    suspend fun roteiro(roteiroId: Id): Roteiro? = cadastroDao.roteiro(roteiroId.valor)?.paraDominio()

    /** Item do modelo ou item extra da visita: os dois se respondem do mesmo jeito. */
    suspend fun itemDaVisita(visitaId: Id, itemId: Id): ItemDeRoteiro? {
        val cabecalho = visitaDao.buscar(visitaId.valor) ?: return null
        return roteiro(Id(cabecalho.roteiroId))?.itens?.firstOrNull { it.id == itemId }
            ?: cabecalho.itensExtras().firstOrNull { it.id == itemId }
    }

    /**
     * Abre a visita e trava por profissional.
     *
     * Quem abre é dono até encerrar. É a regra de conflito escolhida no projeto:
     * o modelo offline permite que duas pessoas preencham a mesma vistoria sem
     * saber uma da outra, e mesclar respostas de vistoria automaticamente
     * significaria inventar um "conforme" que ninguém marcou.
     */
    suspend fun abrir(
        unidadeId: Id,
        nomeDaUnidade: String,
        roteiro: Roteiro,
        autoria: Autoria,
        scoreAnterior: Int?
    ): Visita = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "visitas")
        require(roteiro.situacao == SituacaoDoRoteiro.PUBLICADO) { "Só um modelo publicado pode abrir uma visita." }
        val visita = Visita(
            unidadeId = unidadeId,
            nomeDaUnidade = nomeDaUnidade,
            roteiroId = roteiro.id,
            nomeDoRoteiro = roteiro.nome,
            donoId = autoria.profissionalId,
            iniciadaEm = autoria.em,
            situacao = SituacaoDaVisita.EM_ANDAMENTO,
            scoreAnterior = scoreAnterior,
            roteiroVersao = roteiro.versao
        )
        visitaDao.salvar(visita.paraEntidade())

        auditoria.registrar(
            entidade = Entidade.VISITA,
            registroId = visita.id,
            tipo = TipoDeAlteracao.CRIACAO,
            acao = AcaoDeTrilha.CRIACAO,
            descricao = "Visita aberta · $nomeDaUnidade",
            corpo = JsonDoAplicativo.encodeToString(paraEnvio(visita, null)),
            autoria = autoria,
            unidadeId = unidadeId
        )
        visita
    }

    /**
     * Check-in com localização (G7): o ponto onde a visita começou, gravado logo
     * depois da abertura, quando o aparelho consegue a coordenada. É informativo;
     * sem permissão ou sem sinal a visita segue igual. Só a dona grava, uma vez,
     * com a visita aberta — o servidor confere o mesmo e não deixa mudar depois.
     * Os campos vão só nesta atualização: o servidor mescla e as próximas não os
     * apagam.
     */
    suspend fun registrarCheckIn(visitaId: Id, ponto: br.com.saniflow.core.modelo.Coordenada, em: Instant, autoria: Autoria): Boolean = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val cabecalho = visitaDao.buscar(visitaId.valor) ?: return@withTransaction false
        if (cabecalho.encerradaEm != null || cabecalho.donoId != autoria.profissionalId.valor) return@withTransaction false
        if (!br.com.saniflow.core.checklist.CheckInDaVisita.pontoValido(ponto.latitude, ponto.longitude, ponto.precisaoEmMetros)) return@withTransaction false
        permissaoDeEscrita.exigirModulo(Id(cabecalho.unidadeId), "visitas")
        val corpo = buildJsonObject {
            put("unidadeId", cabecalho.unidadeId)
            put("checkInLatitude", ponto.latitude)
            put("checkInLongitude", ponto.longitude)
            ponto.precisaoEmMetros?.let { put("checkInPrecisaoM", it) }
            put("checkInEmMillis", em.toEpochMilli())
        }
        auditoria.registrar(
            entidade = Entidade.VISITA,
            registroId = visitaId,
            tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.ALTERACAO,
            descricao = "Check-in da visita · ${cabecalho.nomeDaUnidade}",
            corpo = corpo.toString(),
            autoria = autoria,
            unidadeId = Id(cabecalho.unidadeId)
        )
        true
    }

    /** Responde um item. Grava na hora — o preenchimento não tem botão de salvar. */
    suspend fun responder(
        visitaId: Id,
        unidadeId: Id,
        itemId: Id,
        resposta: RespostaDeItem,
        comentario: String?,
        anexos: List<Anexo>,
        autoria: Autoria,
        valor: String? = null
    ) = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "visitas")
        val visitaAtual = requireNotNull(visitaDao.buscar(visitaId.valor)) { "Visita indisponível." }
        require(visitaAtual.unidadeId == unidadeId.valor && visitaAtual.encerradaEm == null) { "A visita não está aberta nesta unidade." }
        // A mesma checagem do servidor (RESPOSTA_INCOERENTE): 5,1 °C numa faixa de
        // até 5 °C não pode subir como conforme, venha de que tela vier.
        val item = itemDaVisita(visitaId, itemId)
        require(item == null || RespostaTipada.coerente(item, resposta, valor)) {
            "A resposta não combina com o tipo do item. Responda novamente."
        }
        anexos.forEach { anexo ->
            val existente = anexoDao.buscarUm(anexo.id.valor)
            anexoDao.salvar((existente ?: anexo.paraEntidade()).copy(unidadeId = unidadeId.valor, visitaId = visitaId.valor))
        }

        val registro = RespostaDeVisita(
            itemId = itemId,
            resposta = resposta,
            valor = valor,
            comentario = comentario,
            anexos = anexos,
            respondidoEm = autoria.em
        )
        val jaExistia = visitaDao.respostasAgora(visitaId.valor).any { it.itemId == itemId.valor }
        visitaDao.salvarResposta(registro.paraEntidade(visitaId))

        auditoria.registrar(
            entidade = Entidade.RESPOSTA_DE_VISITA,
            registroId = itemId,
            tipo = if (jaExistia) TipoDeAlteracao.ATUALIZACAO else TipoDeAlteracao.CRIACAO,
            acao = AcaoDeTrilha.ALTERACAO,
            descricao = "Item respondido · ${resposta.rotulo}",
            corpo = JsonDoAplicativo.encodeToString(
                RespostaParaEnvio(
                    visitaId = visitaId.valor,
                    itemId = itemId.valor,
                    resposta = resposta.name,
                    valor = valor,
                    comentario = comentario,
                    anexos = anexos.map { it.id.valor },
                    respondidoEmMillis = autoria.em.toEpochMilli()
                )
            ),
            autoria = autoria,
            unidadeId = unidadeId,
            valorNovo = listOfNotNull(resposta.name, valor).joinToString(" · ")
        )
    }

    /**
     * Acrescenta um item fora do roteiro à visita aberta.
     *
     * O item entra no relatório num bloco próprio e pode gerar apontamento, mas
     * não muda a nota: a nota compara visitas do mesmo modelo.
     */
    suspend fun adicionarItemExtra(
        visitaId: Id,
        titulo: String,
        texto: String,
        tipo: TipoDeItem,
        gravidade: Gravidade,
        exigeFoto: Boolean,
        autoria: Autoria
    ): ItemDeRoteiro = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val cabecalho = requireNotNull(visitaDao.buscar(visitaId.valor)) { "Visita indisponível." }
        permissaoDeEscrita.exigirModulo(Id(cabecalho.unidadeId), "visitas")
        require(cabecalho.encerradaEm == null && cabecalho.donoId == autoria.profissionalId.valor) {
            "Só quem abriu a visita acrescenta itens, enquanto ela está aberta."
        }
        require(tipo == TipoDeItem.CONFORMIDADE || tipo == TipoDeItem.TEXTO) { "O item extra é de conformidade ou de texto." }
        val tituloLimpo = titulo.trim()
        require(tituloLimpo.length in 1..160) { "Informe o título do item (até 160 caracteres)." }
        require(texto.trim().length <= 2_000) { "O texto do item pode ter até 2.000 caracteres." }
        val extras = cabecalho.itensExtras()
        require(extras.size < LIMITE_DE_EXTRAS) { "A visita já tem itens extras demais." }
        val item = ItemDeRoteiro(
            id = Id.novo(),
            ordem = extras.size + 1,
            bloco = BLOCO_DE_EXTRAS,
            titulo = tituloLimpo,
            texto = texto.trim().ifBlank { tituloLimpo },
            exigeFotoQuandoNaoConforme = tipo == TipoDeItem.CONFORMIDADE && exigeFoto,
            gravidadePadrao = gravidade,
            permiteNaoSeAplica = false,
            tipo = tipo
        )
        val atualizada = cabecalho.copy(itensExtrasJson = RoteiroJson.itensParaTexto(extras + item), pendente = true)
        visitaDao.salvar(atualizada)
        auditoria.registrar(
            entidade = Entidade.VISITA,
            registroId = visitaId,
            tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.ALTERACAO,
            descricao = "Item extra acrescentado · ${item.titulo}",
            corpo = JsonDoAplicativo.encodeToString(paraEnvio(atualizada.paraDominio(), null)),
            autoria = autoria,
            unidadeId = Id(cabecalho.unidadeId),
            valorNovo = item.titulo
        )
        item
    }

    /**
     * Exclui um apontamento lançado por engano. Só gestores, como no servidor,
     * que guarda a exclusão como lógica.
     */
    suspend fun excluirApontamento(apontamentoId: Id, autoria: Autoria) = banco.withTransaction {
        permissaoDeEscrita.exigirPerfilDeGestao()
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val atual = requireNotNull(visitaDao.naoConformidade(apontamentoId.valor)) { "Este apontamento não está mais disponível." }
        permissaoDeEscrita.exigirModulo(Id(atual.unidadeId), "visitas")
        visitaDao.apagarNaoConformidade(apontamentoId.valor)
        auditoria.registrar(
            entidade = Entidade.NAO_CONFORMIDADE,
            registroId = apontamentoId,
            tipo = TipoDeAlteracao.EXCLUSAO,
            acao = AcaoDeTrilha.ALTERACAO,
            descricao = "Apontamento excluído · ${atual.descricao.take(80)}",
            corpo = buildJsonObject { put("unidadeId", atual.unidadeId); put("visitaId", atual.visitaId) }.toString(),
            autoria = autoria,
            unidadeId = Id(atual.unidadeId),
            valorAnterior = atual.descricao,
            versaoBase = atual.versaoNoServidor
        )
    }

    /** Abre o apontamento de não conformidade, com prazo e responsável. */
    suspend fun apontar(
        visitaId: Id,
        unidadeId: Id,
        itemId: Id?,
        descricao: String,
        gravidade: Gravidade,
        prazo: LocalDate,
        responsavel: String,
        anexos: List<Anexo>,
        autoria: Autoria
    ): NaoConformidade = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "visitas")
        val visitaAtual = requireNotNull(visitaDao.buscar(visitaId.valor)) { "Visita indisponível." }
        require(visitaAtual.unidadeId == unidadeId.valor && visitaAtual.encerradaEm == null) { "A visita não está aberta nesta unidade." }
        anexos.forEach { anexo ->
            val existente = anexoDao.buscarUm(anexo.id.valor)
            anexoDao.salvar((existente ?: anexo.paraEntidade()).copy(unidadeId = unidadeId.valor, visitaId = visitaId.valor))
        }

        val apontamento = NaoConformidade(
            visitaId = visitaId,
            itemId = itemId,
            descricao = descricao,
            gravidade = gravidade,
            prazo = prazo,
            responsavel = responsavel,
            anexos = anexos,
            abertaEm = autoria.em
        )
        visitaDao.salvarNaoConformidade(apontamento.paraEntidade(unidadeId))

        auditoria.registrar(
            entidade = Entidade.NAO_CONFORMIDADE,
            registroId = apontamento.id,
            tipo = TipoDeAlteracao.CRIACAO,
            acao = AcaoDeTrilha.CRIACAO,
            descricao = "Não conformidade aberta · ${gravidade.rotulo}",
            corpo = JsonDoAplicativo.encodeToString(
                ApontamentoParaEnvio(
                    id = apontamento.id.valor,
                    visitaId = visitaId.valor,
                    itemId = itemId?.valor,
                    descricao = descricao,
                    gravidade = gravidade.name,
                    prazoIso = prazo.toString(),
                    responsavel = responsavel,
                    anexos = anexos.map { it.id.valor }
                )
            ),
            autoria = autoria,
            unidadeId = unidadeId,
            valorNovo = descricao
        )
        if (itemId != null && anexos.isNotEmpty()) {
            // A foto do apontamento vira evidência da resposta. Item tipado mantém o
            // valor dado (o número fora da faixa já é a não conformidade); só o item
            // de conformidade ainda sem resposta passa a não conforme.
            val existente = visitaDao.respostasAgora(visitaId.valor).firstOrNull { it.itemId == itemId.valor }
            val item = itemDaVisita(visitaId, itemId)
            if (existente != null) {
                val anteriores = anexoDao.buscar(existente.anexos).map { it.paraDominio() }
                responder(visitaId, unidadeId, itemId, RespostaDeItem.valueOf(existente.resposta),
                    existente.comentario ?: descricao, (anteriores + anexos).distinctBy { it.id }, autoria, existente.valor)
            } else if (item == null || item.tipo == TipoDeItem.CONFORMIDADE) {
                responder(visitaId, unidadeId, itemId, RespostaDeItem.NAO_CONFORME, descricao, anexos, autoria)
            }
        }
        apontamento
    }

    suspend fun atribuirAcaoCorretiva(
        apontamentoId: Id,
        unidadeId: Id,
        descricao: String,
        responsavel: String,
        prazo: LocalDate,
        autoria: Autoria,
        detalhes: Acao5W2H.Detalhes = Acao5W2H.Detalhes()
    ): NaoConformidade {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "visitas")
        val acao = descricao.trim()
        val dono = responsavel.trim()
        val w = detalhes.normalizado()
        require(acao.length in 4..2000) { "Descreva a ação corretiva com pelo menos 4 caracteres." }
        require(dono.length in 3..160) { "Informe quem vai executar a correção." }
        w.problema()?.let { throw IllegalArgumentException(it) }
        // Custo é campo financeiro: o servidor só aceita da gestão (CAMPO_FINANCEIRO_NAO_PERMITIDO).
        if (w.custoEstimadoCentavos != null && !permissaoDeEscrita.permiteCadastroTecnico()) {
            throw SecurityException("Só a responsável técnica ou a nutricionista informa o custo estimado.")
        }
        return banco.withTransaction {
            val atual = visitaDao.naoConformidade(apontamentoId.valor)
                ?: error("Esta não conformidade não está disponível neste aparelho.")
            require(atual.unidadeId == unidadeId.valor && atual.fechadaEm == null) {
                "A não conformidade não está aberta nesta unidade."
            }
            val status = atual.situacaoAcao?.let { runCatching { SituacaoDaAcaoCorretiva.valueOf(it) }.getOrNull() }
                ?: SituacaoDaAcaoCorretiva.PENDENTE
            require(status == SituacaoDaAcaoCorretiva.PENDENTE) { "A ação já foi iniciada ou concluída." }
            check(visitaDao.atribuirAcao(apontamentoId.valor, unidadeId.valor, acao, dono, prazo,
                    w.porQue, w.onde, w.como, w.custoEstimadoCentavos) == 1) {
                "A ação mudou enquanto você a editava. Atualize e tente novamente."
            }
            auditoria.registrar(
                entidade = Entidade.NAO_CONFORMIDADE,
                registroId = apontamentoId,
                tipo = TipoDeAlteracao.ATUALIZACAO,
                acao = AcaoDeTrilha.ALTERACAO,
                descricao = "Ação corretiva atribuída",
                corpo = JsonDoAplicativo.encodeToString(AcaoParaEnvio(
                    unidadeId = unidadeId.valor, acaoCorretiva = acao, responsavel = dono,
                    prazoIso = prazo.toString(), situacaoAcao = SituacaoDaAcaoCorretiva.EM_ANDAMENTO.name,
                    porQue = w.porQue, onde = w.onde, como = w.como, custoEstimadoCentavos = w.custoEstimadoCentavos
                )),
                autoria = autoria,
                unidadeId = unidadeId,
                valorNovo = acao,
                versaoBase = atual.versaoNoServidor
            )
            visitaDao.naoConformidade(apontamentoId.valor)!!.paraDominio()
        }
    }

    suspend fun registrarExecucaoDaAcao(
        apontamentoId: Id,
        unidadeId: Id,
        descricao: String,
        autoria: Autoria
    ): NaoConformidade {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "visitas")
        val execucao = descricao.trim()
        require(execucao.length in 4..2000) { "Descreva a correção realizada." }
        return banco.withTransaction {
            val atual = visitaDao.naoConformidade(apontamentoId.valor)
                ?: error("Esta não conformidade não está disponível neste aparelho.")
            require(atual.unidadeId == unidadeId.valor && atual.fechadaEm == null &&
                atual.situacaoAcao == SituacaoDaAcaoCorretiva.EM_ANDAMENTO.name) {
                "Esta ação não está na etapa de execução. Atualize os dados e tente novamente."
            }
            val em = autoria.em
            check(visitaDao.registrarExecucao(apontamentoId.valor, unidadeId.valor, execucao, em) == 1) {
                "A ação mudou enquanto você a editava. Atualize e tente novamente."
            }
            auditoria.registrar(
                entidade = Entidade.NAO_CONFORMIDADE,
                registroId = apontamentoId,
                tipo = TipoDeAlteracao.ATUALIZACAO,
                acao = AcaoDeTrilha.ALTERACAO,
                descricao = "Execução enviada para verificação de eficácia",
                corpo = JsonDoAplicativo.encodeToString(ExecucaoParaEnvio(
                    unidadeId = unidadeId.valor, execucaoDescricao = execucao,
                    execucaoEmMillis = em.toEpochMilli(), situacaoAcao = SituacaoDaAcaoCorretiva.EM_VERIFICACAO.name
                )),
                autoria = autoria,
                unidadeId = unidadeId,
                valorNovo = execucao,
                versaoBase = atual.versaoNoServidor
            )
            visitaDao.naoConformidade(apontamentoId.valor)!!.paraDominio()
        }
    }

    suspend fun verificarEficaciaDaAcao(
        apontamentoId: Id,
        unidadeId: Id,
        eficaz: Boolean,
        evidencia: String,
        autoria: Autoria
    ): NaoConformidade {
        permissaoDeEscrita.exigirPerfilTecnico()
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "visitas")
        val nota = evidencia.trim()
        require(nota.length in 4..2000) { "Descreva como a eficácia foi verificada." }
        return banco.withTransaction {
            val atual = visitaDao.naoConformidade(apontamentoId.valor)
                ?: error("Esta não conformidade não está disponível neste aparelho.")
            require(atual.unidadeId == unidadeId.valor && atual.fechadaEm == null &&
                atual.situacaoAcao == SituacaoDaAcaoCorretiva.EM_VERIFICACAO.name) {
                "Esta ação ainda não aguarda verificação. Atualize os dados e tente novamente."
            }
            val em = autoria.em
            val resultado = if (eficaz) ResultadoDaEficacia.EFICAZ else ResultadoDaEficacia.NAO_EFICAZ
            val situacao = if (eficaz) SituacaoDaAcaoCorretiva.CONCLUIDA else SituacaoDaAcaoCorretiva.EM_ANDAMENTO
            val fechadaEm = em.takeIf { eficaz }
            check(visitaDao.verificarAcao(
                apontamentoId.valor, unidadeId.valor, resultado.name, nota, em, situacao.name, fechadaEm
            ) == 1) { "A ação mudou enquanto você a editava. Atualize e tente novamente." }
            auditoria.registrar(
                entidade = Entidade.NAO_CONFORMIDADE,
                registroId = apontamentoId,
                tipo = TipoDeAlteracao.ATUALIZACAO,
                acao = AcaoDeTrilha.ALTERACAO,
                descricao = if (eficaz) "Eficácia confirmada; não conformidade concluída" else "Ação devolvida para nova execução",
                corpo = JsonDoAplicativo.encodeToString(VerificacaoParaEnvio(
                    unidadeId = unidadeId.valor, resultadoEficacia = resultado.name,
                    verificacaoDescricao = nota, verificacaoEmMillis = em.toEpochMilli(),
                    situacaoAcao = situacao.name, fechada = eficaz,
                    fechadaEmMillis = fechadaEm?.toEpochMilli()
                )),
                autoria = autoria,
                unidadeId = unidadeId,
                valorNovo = "${resultado.rotulo}: $nota",
                versaoBase = atual.versaoNoServidor
            )
            visitaDao.naoConformidade(apontamentoId.valor)!!.paraDominio()
        }
    }

    /** O que ainda falta para poder encerrar. Alimenta a tela de encerramento. */
    suspend fun pendenciasDeEncerramento(visitaId: Id): List<EncerramentoDaVisita.Pendencia> {
        val cabecalho = visitaDao.buscar(visitaId.valor) ?: return emptyList()
        val roteiro = cadastroDao.roteiro(cabecalho.roteiroId)?.paraDominio() ?: return emptyList()
        val visita = montar(visitaId) ?: return emptyList()
        return EncerramentoDaVisita.pendenciasPara(visita, roteiro)
    }

    /**
     * Gera e arquiva o PDF antes de confirmar o encerramento no banco.
     *
     * Devolve `null` quando ainda há pendência: item sem resposta, não
     * conformidade sem foto ou assinatura não coletada. Encerrar assim mesmo
     * produziria um documento assinado com lacuna, e é justamente esse documento
     * que a fiscalização vai ler.
     */
    suspend fun encerrar(
        visitaId: Id,
        assinatura: Assinatura,
        arquivoDaAssinatura: String?,
        autoria: Autoria,
        profissional: String,
        registroProfissional: String?,
        gerarPdf: suspend (RelatorioDeVisita) -> java.io.File,
        /** Check-out com localização (G7): o ponto no momento da assinatura, quando há. */
        checkOut: br.com.saniflow.core.modelo.Coordenada? = null
    ): java.io.File? = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val cabecalho = visitaDao.buscar(visitaId.valor) ?: return@withTransaction null
        permissaoDeEscrita.exigirModulo(Id(cabecalho.unidadeId), "visitas")
        require(cabecalho.encerradaEm == null) { "Esta visita já foi encerrada. Use o relatório existente." }
        require(cabecalho.donoId == autoria.profissionalId.valor) { "Somente quem abriu a visita pode assinar o encerramento." }
        val roteiro = cadastroDao.roteiro(cabecalho.roteiroId)?.paraDominio() ?: return@withTransaction null
        val emAndamento = montar(visitaId)?.copy(assinatura = assinatura) ?: return@withTransaction null

        if (!EncerramentoDaVisita.podeEncerrar(emAndamento, roteiro)) return@withTransaction null

        val encerrada = emAndamento.copy(
            encerradaEm = autoria.em,
            situacao = SituacaoDaVisita.ENCERRADA
        )

        // O arquivo completo vem antes do commit: falha de geração mantém a visita aberta.
        // O nome único impede que uma tentativa interrompida substitua outro relatório.
        val arquivo = gerarPdf(RelatorioDeVisita.montar(encerrada, roteiro, profissional, registroProfissional))
        val hash = hashDoRelatorio(arquivo)
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        visitaDao.arquivarRelatorio(br.com.saniflow.dados.local.RelatorioArquivadoEntidade(
            visitaId.valor, cabecalho.unidadeId, autoria.profissionalId.valor, arquivo.absolutePath, hash
        ))

        visitaDao.encerrar(
            visita = encerrada.paraEntidade(arquivoDaAssinatura),
            respostas = encerrada.respostas.values.map { it.paraEntidade(visitaId) },
            naoConformidades = encerrada.naoConformidades.map { it.paraEntidade(cabecalho.unidadeId.let(::Id)) }
        )

        val score = ScoreDeConformidade.de(encerrada, roteiro)
        auditoria.registrar(
            entidade = Entidade.VISITA,
            registroId = visitaId,
            tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.ASSINATURA,
            descricao = "Relatório assinado · ${cabecalho.nomeDaUnidade} · ${score.percentual}%",
            corpo = comCheckOut(JsonDoAplicativo.encodeToString(paraEnvio(encerrada, score.percentual)), checkOut, autoria.em),
            autoria = autoria,
            unidadeId = Id(cabecalho.unidadeId),
            valorAnterior = SituacaoDaVisita.EM_ANDAMENTO.name,
            valorNovo = SituacaoDaVisita.ENCERRADA.name
        )

        arquivo
    }

    /** Reabre a cópia emitida sem recalcular o roteiro nem substituir a assinatura. */
    suspend fun pdfArquivado(visitaId: Id, profissionalId: Id): java.io.File? {
        permissaoDeEscrita.exigirAutoria(profissionalId)
        val registro = visitaDao.relatorioArquivado(visitaId.valor) ?: return null
        require(registro.profissionalId == profissionalId.valor) { "Entre com a conta que emitiu este relatório." }
        permissaoDeEscrita.exigirModulo(Id(registro.unidadeId), "visitas")
        val arquivo = java.io.File(registro.caminho)
        check(arquivo.isFile && hashDoRelatorio(arquivo) == registro.sha256) {
            "O PDF arquivado está ausente ou danificado neste aparelho. A visita permanece encerrada."
        }
        permissaoDeEscrita.exigirAutoria(profissionalId)
        return arquivo
    }

    private suspend fun hashDoRelatorio(arquivo: java.io.File): String =
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            val hash = java.security.MessageDigest.getInstance("SHA-256")
            arquivo.inputStream().use { entrada ->
                val buffer = ByteArray(8192)
                var tamanho = entrada.read(buffer)
                while (tamanho != -1) {
                    hash.update(buffer, 0, tamanho)
                    tamanho = entrada.read(buffer)
                }
            }
            hash.digest().joinToString("") { "%02x".format(it) }
        }

    /**
     * Score da última visita encerrada, usado como comparação da próxima.
     *
     * É recalculado das respostas em vez de lido de uma coluna: se o roteiro
     * mudou entre as duas visitas, comparar percentuais de denominadores
     * diferentes daria uma variação que não aconteceu.
     */
    suspend fun scoreDaUltimaVisita(unidadeId: Id, modelo: Roteiro? = null): Int? {
        // Só compara com a mesma linhagem: a nota de outro modelo mede outra coisa.
        val todos = cadastroDao.roteirosAgora().mapNotNull { it.paraDominio() }
        val raiz = modelo?.let { ModelosDeVisita.raiz(it.id, todos) }
        val ultima = visitaDao.encerradasAgora(unidadeId.valor, limite = 50)
            .firstOrNull { raiz == null || ModelosDeVisita.raiz(Id(it.roteiroId), todos) == raiz } ?: return null
        val roteiro = cadastroDao.roteiro(ultima.roteiroId)?.paraDominio() ?: return null
        val visita = montar(Id(ultima.id)) ?: return null
        return ScoreDeConformidade.de(visita, roteiro).percentual
    }

    private suspend fun montar(visitaId: Id): Visita? {
        val cabecalho = visitaDao.buscar(visitaId.valor) ?: return null
        val respostas = visitaDao.respostasAgora(visitaId.valor)
        val apontamentos = visitaDao.naoConformidadesAgora(visitaId.valor)

        val idsDeAnexo = (respostas.flatMap { it.anexos } + apontamentos.flatMap { it.anexos }).distinct()
        val anexos = if (idsDeAnexo.isEmpty()) emptyMap() else {
            anexoDao.buscar(idsDeAnexo).associate { it.id to it.paraDominio() }
        }

        return cabecalho.paraDominio(
            respostas = respostas.associate { linha ->
                Id(linha.itemId) to linha.paraDominio(linha.anexos.mapNotNull(anexos::get))
            },
            naoConformidades = apontamentos.map { linha ->
                linha.paraDominio(linha.anexos.mapNotNull(anexos::get))
            }
        )
    }

    /** O corpo do encerramento com o ponto do check-out, só quando há ponto válido. */
    private fun comCheckOut(corpo: String, ponto: br.com.saniflow.core.modelo.Coordenada?, em: Instant): String {
        if (ponto == null || !br.com.saniflow.core.checklist.CheckInDaVisita.pontoValido(ponto.latitude, ponto.longitude, ponto.precisaoEmMetros)) return corpo
        val base = JsonDoAplicativo.parseToJsonElement(corpo) as kotlinx.serialization.json.JsonObject
        return kotlinx.serialization.json.JsonObject(base + buildJsonObject {
            put("checkOutLatitude", ponto.latitude)
            put("checkOutLongitude", ponto.longitude)
            ponto.precisaoEmMetros?.let { put("checkOutPrecisaoM", it) }
            put("checkOutEmMillis", em.toEpochMilli())
        }).toString()
    }

    private fun paraEnvio(visita: Visita, score: Int?) = VisitaParaEnvio(
        id = visita.id.valor,
        unidadeId = visita.unidadeId.valor,
        roteiroId = visita.roteiroId.valor,
        donoId = visita.donoId.valor,
        iniciadaEmMillis = visita.iniciadaEm.toEpochMilli(),
        encerradaEmMillis = visita.encerradaEm?.toEpochMilli(),
        situacao = visita.situacao.name,
        score = score,
        nomeDoRoteiro = visita.nomeDoRoteiro,
        roteiroVersao = visita.roteiroVersao,
        itensExtras = RoteiroJson.itensParaJson(visita.itensExtras)
    )

    private companion object {
        const val LIMITE_DE_EXTRAS = 50
    }
}
