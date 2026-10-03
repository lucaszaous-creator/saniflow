package br.com.saniflow.dados.repositorio

import android.content.Context
import android.util.AtomicFile
import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.enviarFoto
import br.com.saniflow.dados.rede.baixarFoto
import br.com.saniflow.dados.rede.hashDeAnexo
import br.com.saniflow.dados.rede.LIMITE_DE_ANEXO
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull

class SincronizadorDeAnexos(private val contexto: Context, private val banco: BancoLocal, private val api: ApiSaniflow,
    private val credencial: Credencial, private val contaAindaAtiva: suspend () -> Boolean) {

    suspend fun enviar(pendentes: List<AlteracaoPendente>): Boolean = withContext(Dispatchers.IO) {
        var sucesso = true
        val naoEnviados = banco.anexoDao().naoEnviados()
        for (original in naoEnviados) {
            try {
                check(contaAindaAtiva()) { "A conta mudou durante o envio." }
                val vinculo = pendentes.firstNotNullOfOrNull { alteracao ->
                    if (alteracao.entidade !in setOf(Entidade.RESPOSTA_DE_VISITA, Entidade.NAO_CONFORMIDADE)) return@firstNotNullOfOrNull null
                    val corpo = JsonDoAplicativo.parseToJsonElement(alteracao.corpo).jsonObject
                    if (corpo["anexos"]?.jsonArray?.any { it.jsonPrimitive.contentOrNull == original.id } != true) null
                    else corpo["visitaId"]?.jsonPrimitive?.contentOrNull
                }
                val visitaId = requireNotNull(original.visitaId ?: vinculo) { "Evidência sem visita vinculada." }
                val visita = requireNotNull(banco.visitaDao().buscar(visitaId))
                val unidadeId = original.unidadeId ?: visita.unidadeId
                require(unidadeId == visita.unidadeId && banco.cadastroDao().unidade(unidadeId) != null)
                val arquivo = File(original.caminhoLocal).canonicalFile
                val pasta = File(contexto.filesDir, "evidencias").canonicalFile
                val pastaDaConta = File(pasta, hashDeAnexo(credencial.profissionalId.toByteArray())).canonicalFile
                require((arquivo.parentFile == pastaDaConta || arquivo.parentFile == pasta) && arquivo.isFile && arquivo.length() in 4L..LIMITE_DE_ANEXO.toLong()) { "Foto ausente ou fora do armazenamento desta conta." }
                val bytes = arquivo.readBytes()
                val confirmacao = api.enviarFoto(original.id, unidadeId, visitaId, original.capturadoEm, bytes, credencial)
                check(contaAindaAtiva()) { "A conta mudou durante o envio." }
                banco.anexoDao().salvar(original.copy(unidadeId = unidadeId, visitaId = visitaId, enviado = true,
                    sha256 = confirmacao.sha256, urlRemota = confirmacao.caminho))
            } catch (erro: Exception) {
                if (erro is CancellationException) throw erro
                sucesso = false
            }
        }
        sucesso && banco.anexoDao().naoEnviados(1).isEmpty()
    }

    suspend fun dependenciasEnviadas(alteracao: AlteracaoPendente): Boolean {
        if (alteracao.entidade !in setOf(Entidade.RESPOSTA_DE_VISITA, Entidade.NAO_CONFORMIDADE)) return true
        val corpo = JsonDoAplicativo.parseToJsonElement(alteracao.corpo).jsonObject
        val ids = corpo["anexos"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull }.orEmpty()
        return ids.isEmpty() || banco.anexoDao().buscar(ids).let { arquivos -> arquivos.size == ids.distinct().size && arquivos.all { it.enviado } }
    }

    suspend fun baixar(): Boolean = withContext(Dispatchers.IO) {
        var sucesso = true
        var baixados = 0
        for (anexo in banco.anexoDao().enviados()) {
            val hash = anexo.sha256 ?: continue
            val unidade = anexo.unidadeId ?: continue
            if (banco.cadastroDao().unidade(unidade) == null) continue
            val conta = hashDeAnexo(credencial.profissionalId.toByteArray())
            val id = UUID.fromString(anexo.id).toString()
            val arquivo = File(contexto.filesDir, "evidencias/$conta/$id.jpg")
            if (arquivo.isFile && arquivo.length() <= LIMITE_DE_ANEXO && hashDeAnexo(arquivo.readBytes()) == hash) {
                if (anexo.caminhoLocal != arquivo.path) banco.anexoDao().salvar(anexo.copy(caminhoLocal = arquivo.path))
                continue
            }
            if (baixados >= 20) return@withContext false
            try {
                check(contaAindaAtiva())
                val bytes = api.baixarFoto(id, hash, credencial)
                check(contaAindaAtiva())
                check(arquivo.parentFile!!.isDirectory || arquivo.parentFile!!.mkdirs())
                val atomico = AtomicFile(arquivo)
                val saida = atomico.startWrite()
                try { saida.write(bytes); atomico.finishWrite(saida) } catch (erro: Exception) { atomico.failWrite(saida); throw erro }
                banco.anexoDao().salvar(anexo.copy(caminhoLocal = arquivo.path))
                baixados++
            } catch (erro: Exception) {
                if (erro is CancellationException) throw erro
                sucesso = false
            }
        }
        sucesso
    }
}
