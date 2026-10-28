package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.AlteracaoPendenteEntidade
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.EventoDeTrilhaEntidade
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.LIMITE_DE_PDF_DE_DOCUMENTO
import br.com.saniflow.dados.rede.enviarPdfDeDocumento
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant

/**
 * Sobe o PDF dos documentos cadastrados no aparelho.
 *
 * Só depois que o servidor conhece o documento: a criação precisa ter saído da
 * fila e o snapshot precisa ter trazido a versão. Aí o arquivo sobe e o vínculo
 * entra na fila como atualização, igual ao que o portal faz.
 */
class EnviadorDeDocumentos(
    private val banco: BancoLocal,
    private val api: ApiSaniflow,
    private val credencial: Credencial,
    private val pasta: File
) {

    suspend fun enviar(pendentes: List<AlteracaoPendente>): Boolean = withContext(Dispatchers.IO) {
        val arquivos = pasta.listFiles { arquivo -> arquivo.extension == "pdf" }.orEmpty()
        var sucesso = true
        for (arquivo in arquivos) {
            val id = arquivo.nameWithoutExtension
            if (pendentes.any { it.entidade == Entidade.DOCUMENTO && it.registroId.valor == id }) continue
            val documento = banco.cadastroDao().documentoAgora(id) ?: continue
            val versao = banco.sincronizacaoDao().versaoConfirmada(Entidade.DOCUMENTO.name, id) ?: continue
            try {
                check(arquivo.length() in 5L..LIMITE_DE_PDF_DE_DOCUMENTO.toLong()) { "PDF fora do limite." }
                val nome = File(pasta, "$id.nome").takeIf { it.isFile }?.readText()?.ifBlank { null } ?: "${documento.titulo}.pdf"
                val confirmado = api.enviarPdfDeDocumento(id, arquivo.readBytes(), nome, credencial)
                val agora = Instant.now()
                val autor = banco.cadastroDao().profissional(credencial.profissionalId)
                banco.sincronizacaoDao().enfileirar(AlteracaoPendenteEntidade(
                    id = Id.novo().valor,
                    entidade = Entidade.DOCUMENTO.name,
                    registroId = id,
                    tipo = TipoDeAlteracao.ATUALIZACAO.name,
                    corpo = RepositorioDeGestao.corpoDoArquivo(documento.unidadeId, confirmado.caminho, confirmado.nome).toString(),
                    criadaEm = agora,
                    autorId = credencial.profissionalId,
                    autorNome = autor?.nome.orEmpty(),
                    versaoBase = versao
                ))
                banco.sincronizacaoDao().registrarNaTrilha(EventoDeTrilhaEntidade(
                    id = Id.novo().valor, unidadeId = documento.unidadeId, entidade = Entidade.DOCUMENTO.name,
                    registroId = id, acao = AcaoDeTrilha.ALTERACAO.name, descricao = "PDF vinculado ao documento: ${documento.titulo}",
                    autorId = credencial.profissionalId, autorNome = autor?.nome.orEmpty(), autorRegistro = autor?.registroProfissional,
                    latitude = null, longitude = null, valorAnterior = null, valorNovo = confirmado.nome,
                    corrigeEvento = null, registradoEm = agora
                ))
                banco.cadastroDao().salvarDocumentos(listOf(documento.copy(arquivoCaminho = confirmado.caminho)))
                arquivo.delete()
                File(pasta, "$id.nome").delete()
            } catch (erro: Exception) {
                if (erro is CancellationException) throw erro
                sucesso = false
            }
        }
        sucesso
    }
}
