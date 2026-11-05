package br.com.saniflow

import android.Manifest
import android.os.Build
import androidx.test.platform.app.InstrumentationRegistry

/**
 * Concede as permissões em tempo de execução que o app pede ao longo dos
 * fluxos (localização ao iniciar a visita, avisos no Android 13+).
 *
 * Sem isso, a janela de permissão do sistema abre por cima do app no meio do
 * teste e a tela em teste perde o foco. O pedido em si é do sistema, não do
 * app, e não é o que estes testes conferem.
 */
fun concederPermissoesDoApp() {
    val instrumentacao = InstrumentationRegistry.getInstrumentation()
    val pacote = instrumentacao.targetContext.packageName
    val permissoes = buildList {
        add(Manifest.permission.ACCESS_FINE_LOCATION)
        add(Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
    }
    permissoes.forEach { instrumentacao.uiAutomation.grantRuntimePermission(pacote, it) }
}
