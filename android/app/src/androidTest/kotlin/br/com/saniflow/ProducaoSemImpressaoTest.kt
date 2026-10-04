package br.com.saniflow

import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.dados.Semente
import br.com.saniflow.dados.repositorio.RepositorioDeAcesso
import br.com.saniflow.telas.autoria
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDateTime

@RunWith(AndroidJUnit4::class)
class ProducaoSemImpressaoTest {
    @Test fun registraLoteSemImpressoraMantendoRastreioEFilaOffline() = runBlocking {
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        withTimeout(15_000) {
            while (app.banco.cadastroDao().profissionaisAgora().isEmpty()) delay(50)
        }
        assertEquals(RepositorioDeAcesso.Resultado.Entrou, app.repositorioDeAcesso.entrarEmDemonstracao())
        app.sessao.escolherUnidade(Semente.UNIDADE, "Vila Nova")
        val produto = app.repositorioDeCadastro.produtos(Semente.UNIDADE).first().first()
        val trabalhosAntes = app.banco.impressaoDao().trabalhosAbertos().first().map { it.id }
        try {
            val (lote, _) = app.repositorioDeLotes.etiquetar(
                unidadeId = Semente.UNIDADE, produtoId = produto.id, nomeDoProduto = produto.nome,
                conservacao = produto.conservacoesDisponiveis.firstOrNull() ?: Conservacao.RESFRIADO,
                manipuladoEm = LocalDateTime.now(), quantidade = 2.5, unidadeDeMedida = "kg",
                localId = null, nomeDoLocal = null, autoria = app.estadoDaSessao().autoria(), nomeDaUnidade = "Vila Nova"
            )
            assertNotNull(app.repositorioDeLotes.buscar(lote.id))
            assertEquals(2.5, app.repositorioDeLotes.buscar(lote.id)!!.quantidade, 0.001)
            assertEquals("kg", app.repositorioDeLotes.buscar(lote.id)!!.unidadeDeMedida)
            assertEquals(1, app.repositorioDeLotes.movimentos(lote.id).first().size)
            assertEquals(1, app.banco.sincronizacaoDao().pendentes().count { it.registroId == lote.id.valor })
            assertEquals(trabalhosAntes, app.banco.impressaoDao().trabalhosAbertos().first().map { it.id })
        } finally { app.sessao.sair() }
    }
}
