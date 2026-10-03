package br.com.saniflow.dados.repositorio

import android.content.Context
import androidx.room.withTransaction
import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.ChaveDeVersao
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.local.EventoDeTrilhaEntidade
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.hashDeAnexo
import java.io.File
import java.time.Instant
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.put
import kotlinx.serialization.json.add

/** Arquiva o original após confirmação da pessoa e restaura o snapshot, sem rebase. */
class RevisaoDePendencias(private val contexto: Context, private val banco: BancoLocal, private val api: ApiSaniflow,
    private val credencial: Credencial, private val estado: Sessao.Estado, private val contaAindaAtiva: suspend () -> Boolean) {
    suspend fun arquivarERecarregar(id: String) = withContext(Dispatchers.IO) {
        require(!estado.emDemonstracao && credencial.profissionalId == estado.profissionalId?.valor && contaAindaAtiva())
        val dao = banco.sincronizacaoDao()
        val escolhida = requireNotNull(dao.pendentes().firstOrNull { it.id == id && it.autorId == credencial.profissionalId })
        val chave = ChaveDeVersao.registro(escolhida.entidade, escolhida.registroId, escolhida.corpo)
        val snapshot = api.baixarSnapshot(credencial).getOrThrow()
        check(contaAindaAtiva()) { "A conta mudou. Abra a fila novamente." }
        val remoto = snapshot.registros.entries.firstOrNull { it.key.equals(escolhida.entidade, ignoreCase = true) }?.value
            ?.firstOrNull { ChaveDeVersao.registro(escolhida.entidade, it.id, it.corpo.toString()) == chave }
        requireNotNull(remoto) { "A versão atual não está disponível para sua conta. A pendência continua preservada." }
        val grupo = dao.pendentes().filter { it.autorId == credencial.profissionalId && it.entidade == escolhida.entidade &&
            ChaveDeVersao.registro(it.entidade, it.registroId, it.corpo) == chave }
        require(grupo.any { it.id == id })
        val pasta = File(contexto.filesDir, "pendencias-arquivadas/${hashDeAnexo(credencial.profissionalId.toByteArray())}")
        check(pasta.isDirectory || pasta.mkdirs())
        val copia = buildJsonArray { grupo.forEach { linha -> add(buildJsonObject {
            put("id", linha.id); put("entidade", linha.entidade); put("registroId", linha.registroId); put("tipo", linha.tipo)
            put("corpo", linha.corpo); put("criadaEmMillis", linha.criadaEm.toEpochMilli()); put("autorId", linha.autorId)
            put("autorNome", linha.autorNome); put("versaoBase", linha.versaoBase); put("tentativas", linha.tentativas); put("ultimoErro", linha.ultimoErro)
        }) } }
        val atomico = android.util.AtomicFile(File(pasta, "${Id.novo().valor}.json"))
        val saida = atomico.startWrite()
        try { saida.write(copia.toString().toByteArray()); atomico.finishWrite(saida) } catch (erro: Exception) { atomico.failWrite(saida); throw erro }
        banco.withTransaction {
            check(contaAindaAtiva())
            dao.remover(grupo.map { it.id })
            ImportadorDeSnapshot.aplicar(banco, snapshot, credencial.profissionalId, estado.nome,
                snapshot.profissionais.firstOrNull { it.id == credencial.profissionalId }?.email.orEmpty(), estado.perfil, estado.registroProfissional)
            dao.registrarNaTrilha(EventoDeTrilhaEntidade(Id.novo().valor, remoto.unidadeId, escolhida.entidade, escolhida.registroId,
                "ALTERACAO", "Pendência local arquivada após revisão; versão atual do servidor restaurada.",
                credencial.profissionalId, estado.nome, estado.registroProfissional, null, null, null, null, null, Instant.now()))
        }
    }
    suspend fun tentarNovamente(id: String) {
        require(contaAindaAtiva())
        val dao = banco.sincronizacaoDao()
        val linha = requireNotNull(dao.pendentes().firstOrNull { it.id == id && it.autorId == credencial.profissionalId })
        dao.enfileirar(linha.copy(tentativas = 0, ultimaTentativaEm = null, ultimoErro = null))
    }
}
