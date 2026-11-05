package br.com.saniflow

import android.util.Log
import org.junit.rules.TestWatcher
import org.junit.runner.Description

/**
 * Escreve no logcat a falha do corpo do teste antes de a regra da tela fechar a Activity.
 *
 * Quando uma composição ou um efeito lança dentro do teste, a regra do Compose
 * guarda a exceção e a relança na espera seguinte do teste. A composição que
 * falhou fica inconsistente, e o fechamento da Activity pela regra a descarta:
 * o descarte derruba o processo (`ArrayIndexOutOfBoundsException` em
 * `SlotWriter.moveSlotGapTo`) antes de o runner relatar a falha original, e o
 * relatório mostra só o efeito. Foi o que aconteceu na main em 05/11/2026 com
 * `EntradaLocalhostNaTelaTest`: o corpo terminou 1,5 s depois do toque em
 * "Entrar", bem antes de qualquer espera esgotar, e a causa sumiu.
 *
 * Use com ordem maior que a da regra da tela, para ficar por dentro dela e ver
 * a exceção antes do fechamento. Só registra: não repete nem engole nada.
 */
class PrimeiraFalha : TestWatcher() {
    override fun failed(e: Throwable, description: Description) {
        Log.e(ETIQUETA, "Falha original de ${description.displayName}", e)
    }

    companion object {
        const val ETIQUETA = "PrimeiraFalha"
    }
}
