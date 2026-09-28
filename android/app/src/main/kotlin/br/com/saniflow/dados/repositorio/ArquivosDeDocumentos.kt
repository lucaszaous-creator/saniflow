package br.com.saniflow.dados.repositorio

import android.util.AtomicFile
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

/** Cache privada por conta e revisão do arquivo, nunca pela URL de download. */
class ArquivosDeDocumentos(private val app: SaniflowApp) {
    suspend fun obter(id: Id): File = withContext(Dispatchers.IO) {
        val sessao = app.estadoDaSessao()
        val pessoa = requireNotNull(sessao.profissionalId) { "Entre com sua conta para abrir documentos." }
        require(sessao.autenticado && !sessao.emDemonstracao) { "Os PDFs reais estão disponíveis nas contas autenticadas." }
        require(Regex("[0-9a-fA-F-]{36}").matches(pessoa.valor) && Regex("[0-9a-fA-F-]{36}").matches(id.valor))
        val dao = app.banco.cadastroDao()
        val documento = requireNotNull(dao.documentoAgora(id.valor)) { "Sincronize o acervo para acessar este documento." }
        require(documento.unidadeId == sessao.unidadeAtual?.valor) { "Selecione a unidade deste documento." }
        val caminho = requireNotNull(documento.arquivoCaminho) { "Este documento ainda não tem PDF vinculado." }
        val revisao = MessageDigest.getInstance("SHA-256").digest(caminho.toByteArray()).joinToString("") { "%02x".format(it) }
        val pasta = File(app.filesDir, "documentos/${pessoa.valor}/${id.valor}")
        check(pasta.isDirectory || pasta.mkdirs()) { "Não foi possível preparar o armazenamento do documento." }
        val arquivo = File(pasta, "$revisao.pdf")
        if (!arquivo.isFile || arquivo.length() !in 5L..10L * 1024 * 1024) {
            val credencial = requireNotNull(app.credencialDeSincronizacao()) { "Entre novamente para baixar o PDF." }
            require(credencial.profissionalId == pessoa.valor) { "A conta mudou. Abra o documento novamente." }
            val bytes = app.api.baixarPdfDocumento(id.valor, revisao, credencial)
            val atomico = AtomicFile(arquivo)
            val saida = atomico.startWrite()
            try {
                saida.write(bytes)
                atomico.finishWrite(saida)
            } catch (erro: Exception) {
                atomico.failWrite(saida)
                throw erro
            }
        }
        val atual = app.estadoDaSessao()
        require(atual.autenticado && atual.profissionalId == pessoa && atual.unidadeAtual == sessao.unidadeAtual &&
            dao.documentoAgora(id.valor)?.arquivoCaminho == caminho) { "A sessão ou o documento mudou. Abra novamente." }
        arquivo
    }
}
