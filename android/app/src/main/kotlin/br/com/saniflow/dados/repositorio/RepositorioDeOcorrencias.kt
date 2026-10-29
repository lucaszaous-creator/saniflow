package br.com.saniflow.dados.repositorio

import androidx.room.withTransaction
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.ocorrencia.CategoriaDeOcorrencia
import br.com.saniflow.core.ocorrencia.RegraDaOcorrencia
import br.com.saniflow.core.ocorrencia.SituacaoDaOcorrencia
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.OcorrenciaDao
import br.com.saniflow.dados.local.OcorrenciaEntidade
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Ocorrências e reclamações (G8) no aparelho.
 *
 * Grava primeiro no banco local e enfileira o envio, como todo registro: a
 * cozinha registra sem sinal. O id nasce quando o formulário abre; tocar duas
 * vezes em «Registrar» com o mesmo id não cria outra ocorrência, e o servidor
 * reconhece a repetição (C1).
 *
 * O servidor decide (20261030120000_ocorrencias.sql): só a gestão muda a
 * situação, encerrar exige conclusão e a nota sai com a autoria da sessão. Aqui
 * a mesma regra do núcleo avisa antes de enfileirar.
 */
class RepositorioDeOcorrencias(
    private val banco: BancoLocal,
    private val dao: OcorrenciaDao,
    private val cadastroDao: CadastroDao,
    private val auditoria: Auditoria,
    private val permissaoDeEscrita: PermissaoDeEscrita
) {

    suspend fun registrar(
        id: Id,
        unidadeId: Id,
        categoria: CategoriaDeOcorrencia?,
        descricao: String,
        ocorridoEmMillis: Long,
        lotes: List<String>,
        autoria: Autoria
    ) {
        permissaoDeEscrita.exigirUnidade(unidadeId)
        RegraDaOcorrencia.erroNoRegistro(categoria?.name, descricao, ocorridoEmMillis, autoria.em.toEpochMilli(), lotes)
            ?.let { throw IllegalArgumentException(RegraDaOcorrencia.mensagem(it)) }
        val tipo = requireNotNull(categoria)
        val unidade = cadastroDao.unidade(unidadeId.valor)?.nome ?: "Unidade"
        banco.withTransaction {
            // Toque repetido no mesmo formulário: a ocorrência já está na fila.
            if (dao.buscar(id.valor) != null) return@withTransaction
            val registradoEm = autoria.em.toEpochMilli()
            dao.salvar(
                OcorrenciaEntidade(
                    id = id.valor, unidadeId = unidadeId.valor, categoria = tipo.name, descricao = descricao.trim(),
                    ocorridoEmMillis = ocorridoEmMillis, registradoEmMillis = registradoEm,
                    autorId = autoria.profissionalId.valor, autorNome = autoria.nome,
                    situacao = SituacaoDaOcorrencia.ABERTA.name,
                    lotesJson = JsonArray(lotes.map { kotlinx.serialization.json.JsonPrimitive(it) }).toString(),
                    pendente = true
                )
            )
            val corpo = buildJsonObject {
                put("id", id.valor)
                put("unidadeId", unidadeId.valor)
                put("categoria", tipo.name)
                put("descricao", descricao.trim())
                put("ocorridoEmMillis", ocorridoEmMillis)
                put("registradoEmMillis", registradoEm)
                put("situacao", SituacaoDaOcorrencia.ABERTA.name)
                put("lotesIds", buildJsonArray { lotes.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
                put("autorId", autoria.profissionalId.valor)
                put("autorNome", autoria.nome)
            }
            auditoria.registrar(
                entidade = Entidade.OCORRENCIA, registroId = id, tipo = TipoDeAlteracao.CRIACAO, acao = AcaoDeTrilha.CRIACAO,
                descricao = "Ocorrência registrada: ${tipo.rotulo} · $unidade", corpo = corpo.toString(), autoria = autoria,
                unidadeId = unidadeId, valorNovo = tipo.rotulo, versaoBase = 0
            )
        }
    }

    suspend fun acrescentarNota(id: Id, texto: String, autoria: Autoria) {
        val atual = requireNotNull(dao.buscar(id.valor)) { "Ocorrência não encontrada no aparelho." }
        permissaoDeEscrita.exigirUnidade(Id(atual.unidadeId))
        require(atual.situacao != SituacaoDaOcorrencia.ENCERRADA.name) { RegraDaOcorrencia.mensagem("OCORRENCIA_ENCERRADA") }
        require(RegraDaOcorrencia.notaValida(texto)) { "Escreva a nota antes de salvar." }
        alterar(atual, autoria, texto.trim(), null, null, "Nota na ocorrência")
    }

    suspend fun mudarSituacao(id: Id, depois: SituacaoDaOcorrencia, conclusao: String?, autoria: Autoria) {
        val atual = requireNotNull(dao.buscar(id.valor)) { "Ocorrência não encontrada no aparelho." }
        permissaoDeEscrita.exigirPerfilDeGestao()
        permissaoDeEscrita.exigirUnidade(Id(atual.unidadeId))
        val antes = SituacaoDaOcorrencia.valueOf(atual.situacao)
        RegraDaOcorrencia.erroNaMudanca(antes, depois, gestao = true, conclusao = conclusao)
            ?.let { throw IllegalArgumentException(RegraDaOcorrencia.mensagem(it)) }
        alterar(atual, autoria, null, depois, conclusao?.trim()?.takeIf { depois == SituacaoDaOcorrencia.ENCERRADA },
            "Ocorrência: ${antes.rotulo} → ${depois.rotulo}")
    }

    /**
     * Atualização esparsa: só o que muda sobe. A nota fica visível no aparelho
     * marcada como pendente até o snapshot trazer a versão do servidor.
     */
    private suspend fun alterar(
        atual: OcorrenciaEntidade,
        autoria: Autoria,
        nota: String?,
        situacao: SituacaoDaOcorrencia?,
        conclusao: String?,
        descricaoDaTrilha: String
    ) = banco.withTransaction {
        val agora = autoria.em.toEpochMilli()
        val notaLocal = buildJsonObject {
            put("id", Id.novo().valor)
            put("emMillis", agora)
            put("autorId", autoria.profissionalId.valor)
            put("autorNome", autoria.nome)
            put("pendente", true)
            nota?.let { put("texto", it) }
            situacao?.let { put("situacao", it.name); put("situacaoAnterior", atual.situacao) }
        }
        val notas = runCatching { JsonDoAplicativo.parseToJsonElement(atual.notasJson) as JsonArray }.getOrDefault(JsonArray(emptyList()))
        val encerrando = situacao == SituacaoDaOcorrencia.ENCERRADA
        dao.salvar(
            atual.copy(
                situacao = situacao?.name ?: atual.situacao,
                notasJson = JsonArray(notas + notaLocal).toString(),
                conclusao = if (encerrando) conclusao else atual.conclusao,
                encerradaPorNome = if (encerrando) autoria.nome else atual.encerradaPorNome,
                encerradaEmMillis = if (encerrando) agora else atual.encerradaEmMillis,
                pendente = true
            )
        )
        val corpo: JsonObject = buildJsonObject {
            put("id", atual.id)
            put("unidadeId", atual.unidadeId)
            nota?.let { put("novaNota", it) }
            situacao?.let { put("situacao", it.name) }
            conclusao?.let { put("conclusao", it) }
        }
        auditoria.registrar(
            entidade = Entidade.OCORRENCIA, registroId = Id(atual.id), tipo = TipoDeAlteracao.ATUALIZACAO, acao = AcaoDeTrilha.ALTERACAO,
            descricao = descricaoDaTrilha, corpo = corpo.toString(), autoria = autoria, unidadeId = Id(atual.unidadeId),
            valorAnterior = situacao?.let { SituacaoDaOcorrencia.valueOf(atual.situacao).rotulo },
            // Sem base explícita: a fila usa a versão confirmada no snapshot e encadeia
            // as alterações que ainda não subiram (PlanejamentoDeVersao).
            valorNovo = situacao?.rotulo ?: nota
        )
    }
}
