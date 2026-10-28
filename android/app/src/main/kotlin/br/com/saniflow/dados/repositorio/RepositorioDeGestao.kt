package br.com.saniflow.dados.repositorio

import androidx.room.withTransaction
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.TipoCompromisso
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.CompromissoEntidade
import br.com.saniflow.dados.local.DocumentoEntidade
import br.com.saniflow.dados.local.EquipamentoEntidade
import br.com.saniflow.dados.local.LoteDao
import br.com.saniflow.dados.local.TemperaturaDao
import br.com.saniflow.dados.local.paraDominio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * O que antes só o portal criava: compromisso, equipamento e documento, mais a
 * exclusão de lançamento errado.
 *
 * Os corpos seguem os campos que o portal já envia (`site/portal/portal.js`),
 * para que o servidor receba a mesma coisa venha de onde vier. Exclusão é
 * sempre lógica no servidor e só gestor pode, como lá.
 */
class RepositorioDeGestao(
    private val banco: BancoLocal,
    private val cadastroDao: CadastroDao,
    private val loteDao: LoteDao,
    private val temperaturaDao: TemperaturaDao,
    private val auditoria: Auditoria,
    private val permissaoDeEscrita: PermissaoDeEscrita,
    /** Pasta dos PDFs que ainda vão subir; a sincronização envia e vincula. */
    private val pastaDeDocumentosPendentes: File
) {

    suspend fun podeGerir(): Boolean = permissaoDeEscrita.permiteGestao()

    // ── Agenda ────────────────────────────────────────────────────────────

    /** Pessoas que podem receber compromisso na unidade: as que têm acesso a ela. */
    suspend fun responsaveisDaUnidade(unidadeId: Id): List<Pair<Id, String>> =
        cadastroDao.profissionaisAgora()
            .filter { unidadeId.valor in it.unidades }
            .map { Id(it.id) to it.nome }

    suspend fun compromisso(id: Id): CompromissoEntidade? = cadastroDao.compromissoAgora(id.valor)

    /**
     * Cria ou reagenda um compromisso.
     *
     * Reagendar exige a versão sincronizada, como a mudança de situação: mexer
     * em compromisso que o servidor ainda não viu cria duas agendas diferentes.
     */
    suspend fun salvarCompromisso(
        id: Id?,
        unidadeId: Id,
        profissionalId: Id,
        quando: LocalDateTime,
        duracaoEmMinutos: Int,
        tipo: TipoCompromisso,
        situacao: SituacaoCompromisso,
        observacao: String,
        autoria: Autoria
    ): Id {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "agenda")
        val descricao = observacao.trim()
        require(descricao.length in 3..500) { "Descreva o compromisso com 3 a 500 caracteres." }
        require(duracaoEmMinutos in 1..1440) { "A duração precisa ficar entre 1 e 1.440 minutos." }
        return banco.withTransaction {
            val unidade = requireNotNull(cadastroDao.unidade(unidadeId.valor)) { "Unidade indisponível neste aparelho." }
            require(responsaveisDaUnidade(unidadeId).any { it.first == profissionalId }) {
                "Escolha um responsável com acesso a esta unidade."
            }
            val anterior = id?.let { cadastroDao.compromissoAgora(it.valor) }
            if (id != null) {
                requireNotNull(anterior) { "Compromisso indisponível." }
                require(anterior.unidadeId == unidadeId.valor) { "O compromisso pertence a outra unidade." }
                require(anterior.profissionalId == autoria.profissionalId.valor || permissaoDeEscrita.permiteGestao()) {
                    "Este compromisso está atribuído a outra pessoa."
                }
                require(!anterior.pendente) { "Aguarde a sincronização da alteração anterior antes de reagendar." }
                require(anterior.versaoNoServidor != null) { "Sincronize a agenda antes de reagendar este compromisso." }
            }
            val registro = id ?: Id.novo()
            val linha = CompromissoEntidade(
                id = registro.valor,
                unidadeId = unidadeId.valor,
                nomeDaUnidade = unidade.nome,
                profissionalId = profissionalId.valor,
                quando = quando.withSecond(0).withNano(0),
                duracaoEmMinutos = duracaoEmMinutos,
                tipo = tipo.name,
                situacao = situacao.name,
                observacao = descricao,
                atualizadoEm = autoria.em,
                pendente = true,
                versaoNoServidor = anterior?.versaoNoServidor
            )
            cadastroDao.salvarCompromissos(listOf(linha))
            val corpo = buildJsonObject {
                put("id", registro.valor)
                put("unidadeId", unidadeId.valor)
                put("profissionalId", profissionalId.valor)
                put("quando", linha.quando.format(QUANDO))
                put("duracaoEmMinutos", duracaoEmMinutos)
                put("tipo", tipo.name)
                put("situacao", situacao.name)
                put("observacao", descricao)
            }
            auditoria.registrar(
                entidade = Entidade.COMPROMISSO,
                registroId = registro,
                tipo = if (anterior == null) TipoDeAlteracao.CRIACAO else TipoDeAlteracao.ATUALIZACAO,
                acao = if (anterior == null) AcaoDeTrilha.CRIACAO else AcaoDeTrilha.ALTERACAO,
                descricao = if (anterior == null) "Compromisso agendado: ${tipo.rotulo} · ${unidade.nome}"
                    else "Compromisso reagendado: ${tipo.rotulo} · ${unidade.nome}",
                corpo = corpo.toString(),
                autoria = autoria,
                unidadeId = unidadeId,
                valorAnterior = anterior?.let { "${it.quando.format(QUANDO)} · ${it.duracaoEmMinutos} min" },
                valorNovo = "${linha.quando.format(QUANDO)} · $duracaoEmMinutos min",
                versaoBase = anterior?.versaoNoServidor ?: 0
            )
            registro
        }
    }

    suspend fun excluirCompromisso(id: Id, autoria: Autoria) = excluir(Entidade.COMPROMISSO, id, autoria,
        buscar = { cadastroDao.compromissoAgora(id.valor)?.let { Triple(it.unidadeId, it.observacao ?: it.tipo, it.versaoNoServidor) } },
        modulo = "agenda",
        apagar = { cadastroDao.apagarCompromisso(id.valor) })

    suspend fun excluirMedicao(id: Id, autoria: Autoria) = excluir(Entidade.MEDICAO, id, autoria,
        buscar = { temperaturaDao.medicaoAgora(id.valor)?.let { Triple(it.unidadeId, "${it.nomeDoEquipamento} · ${it.leitura} °C", null) } },
        modulo = "temperaturas",
        apagar = { temperaturaDao.apagarMedicao(id.valor) })

    suspend fun excluirLote(id: Id, autoria: Autoria) = excluir(Entidade.LOTE, id, autoria,
        buscar = { loteDao.buscar(id.valor)?.let { Triple(it.unidadeId, "${it.nomeDoProduto} · lote ${it.codigo}", null) } },
        modulo = "validades",
        apagar = { loteDao.apagarMovimentos(id.valor); loteDao.apagar(id.valor) })

    /**
     * Exclusão de lançamento errado.
     *
     * O registro sai do aparelho na hora e a fila leva a exclusão; o servidor
     * guarda como exclusão lógica, então a trilha continua contando a história.
     */
    private suspend fun excluir(
        entidade: Entidade,
        id: Id,
        autoria: Autoria,
        buscar: suspend () -> Triple<String, String, Long?>?,
        modulo: String,
        apagar: suspend () -> Unit
    ) = banco.withTransaction {
        permissaoDeEscrita.exigirPerfilDeGestao()
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val (unidadeId, descricao, versao) = buscar() ?: error("Este registro não está mais disponível neste aparelho.")
        permissaoDeEscrita.exigirModulo(Id(unidadeId), modulo)
        apagar()
        auditoria.registrar(
            entidade = entidade,
            registroId = id,
            tipo = TipoDeAlteracao.EXCLUSAO,
            acao = AcaoDeTrilha.ALTERACAO,
            descricao = "Registro excluído por lançamento errado · $descricao",
            corpo = buildJsonObject { put("unidadeId", unidadeId) }.toString(),
            autoria = autoria,
            unidadeId = Id(unidadeId),
            valorAnterior = descricao,
            versaoBase = versao
        )
    }

    // ── Equipamentos ─────────────────────────────────────────────────────

    fun equipamentos(unidadeId: Id): Flow<List<Equipamento>> =
        cadastroDao.todosEquipamentosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun equipamento(id: Id): Equipamento? = cadastroDao.equipamento(id.valor)?.paraDominio()

    /** Mesmas regras do cadastro do portal: faixa válida e ao menos um turno obrigatório. */
    suspend fun salvarEquipamento(
        id: Id?,
        unidadeId: Id,
        nome: String,
        minimo: Double,
        maximo: Double,
        turnos: Set<Turno>,
        ativo: Boolean,
        autoria: Autoria
    ): Equipamento {
        permissaoDeEscrita.exigirPerfilDeGestao()
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "temperaturas")
        val limpo = nome.trim()
        require(limpo.length in 2..160) { "Informe o nome do equipamento." }
        require(minimo.isFinite() && maximo.isFinite() && minimo <= maximo && minimo >= -100 && maximo <= 300) {
            "Informe uma faixa válida, com mínimo menor ou igual ao máximo."
        }
        require(turnos.isNotEmpty()) { "Selecione ao menos um turno obrigatório." }
        return banco.withTransaction {
            val anterior = id?.let { cadastroDao.equipamento(it.valor) }
            if (id != null) {
                requireNotNull(anterior) { "Equipamento indisponível." }
                require(anterior.unidadeId == unidadeId.valor) { "O equipamento pertence a outra unidade." }
            }
            val equipamento = Equipamento(
                id = id ?: Id.novo(), unidadeId = unidadeId, nome = limpo,
                faixa = FaixaTemperatura(minimo, maximo), turnosObrigatorios = turnos, ativo = ativo
            )
            cadastroDao.salvarEquipamentos(listOf(EquipamentoEntidade(
                id = equipamento.id.valor, unidadeId = unidadeId.valor, nome = limpo, minimo = minimo, maximo = maximo,
                turnos = Turno.entries.filter { it in turnos }.map { it.name }, ativo = ativo, atualizadoEm = autoria.em
            )))
            auditoria.registrar(
                entidade = Entidade.EQUIPAMENTO,
                registroId = equipamento.id,
                tipo = if (anterior == null) TipoDeAlteracao.CRIACAO else TipoDeAlteracao.ATUALIZACAO,
                acao = if (anterior == null) AcaoDeTrilha.CRIACAO else AcaoDeTrilha.ALTERACAO,
                descricao = if (anterior == null) "Equipamento cadastrado: $limpo" else "Equipamento alterado: $limpo",
                corpo = buildJsonObject {
                    put("id", equipamento.id.valor)
                    put("unidadeId", unidadeId.valor)
                    put("nome", limpo)
                    put("minimo", minimo)
                    put("maximo", maximo)
                    put("turnos", buildJsonArray { Turno.entries.filter { it in turnos }.forEach { add(JsonPrimitive(it.name)) } })
                    put("ativo", ativo)
                }.toString(),
                autoria = autoria,
                unidadeId = unidadeId,
                valorAnterior = anterior?.let { "${it.nome} · ${it.minimo} a ${it.maximo} °C" },
                valorNovo = "$limpo · $minimo a $maximo °C",
                versaoBase = if (anterior == null) 0 else null
            )
            equipamento
        }
    }

    // ── Documentos ───────────────────────────────────────────────────────

    /**
     * Cadastra o documento e guarda o PDF para envio.
     *
     * O registro sobe pela fila como no portal; o arquivo sobe depois, pela
     * sincronização, quando o servidor já conhece o documento. Foto vira PDF
     * de uma página antes de chegar aqui.
     */
    suspend fun criarDocumento(
        unidadeId: Id,
        titulo: String,
        tipo: TipoDocumento,
        emitidoEm: LocalDate,
        venceEm: LocalDate?,
        pdf: File?,
        nomeDoArquivo: String?,
        autoria: Autoria
    ): Id {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "documentos")
        val limpo = titulo.trim()
        require(limpo.length in 3..160) { "Informe um título de 3 a 160 caracteres." }
        require(venceEm == null || !venceEm.isBefore(emitidoEm)) { "O vencimento não pode ser anterior à emissão." }
        pdf?.let { require(it.isFile && it.length() in 5L..LIMITE_DE_PDF) { "Selecione um PDF de até 10 MB." } }
        val id = Id.novo()
        if (pdf != null) withContext(Dispatchers.IO) {
            check(pastaDeDocumentosPendentes.isDirectory || pastaDeDocumentosPendentes.mkdirs())
            val destino = File(pastaDeDocumentosPendentes, "${id.valor}.pdf")
            pdf.copyTo(destino, overwrite = true)
            nomeDoArquivo?.let { File(pastaDeDocumentosPendentes, "${id.valor}.nome").writeText(it.take(160)) }
        }
        banco.withTransaction {
            cadastroDao.salvarDocumentos(listOf(DocumentoEntidade(
                id = id.valor, unidadeId = unidadeId.valor, titulo = limpo, tipo = tipo.name, versao = 1,
                emitidoEm = emitidoEm, venceEm = venceEm, anexoId = null, substituiVersao = null,
                atualizadoEm = autoria.em
            )))
            auditoria.registrar(
                entidade = Entidade.DOCUMENTO,
                registroId = id,
                tipo = TipoDeAlteracao.CRIACAO,
                acao = AcaoDeTrilha.CRIACAO,
                descricao = "Documento cadastrado: $limpo",
                corpo = buildJsonObject {
                    put("id", id.valor)
                    put("unidadeId", unidadeId.valor)
                    put("titulo", limpo)
                    put("tipo", tipo.name)
                    put("versao", 1)
                    put("emitidoEmIso", emitidoEm.toString())
                    put("venceEmIso", venceEm?.toString()?.let { JsonPrimitive(it) } ?: JsonNull)
                    put("substituiVersao", JsonNull)
                }.toString(),
                autoria = autoria,
                unidadeId = unidadeId,
                valorNovo = "${tipo.rotulo} · emitido em $emitidoEm",
                versaoBase = 0
            )
        }
        return id
    }

    /** Documentos cujo PDF ainda está no aparelho, esperando subir. */
    fun pdfsPendentes(): Set<String> =
        pastaDeDocumentosPendentes.listFiles { arquivo -> arquivo.extension == "pdf" }
            ?.map { it.nameWithoutExtension }?.toSet().orEmpty()

    companion object {
        const val LIMITE_DE_PDF = 10L * 1024 * 1024
        private val QUANDO: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss")

        /** Corpo do vínculo do arquivo, igual ao do portal depois do envio. */
        fun corpoDoArquivo(unidadeId: String, caminho: String, nome: String): JsonObject = buildJsonObject {
            put("unidadeId", unidadeId)
            put("arquivoCaminho", caminho)
            put("arquivoNome", nome)
        }
    }
}
