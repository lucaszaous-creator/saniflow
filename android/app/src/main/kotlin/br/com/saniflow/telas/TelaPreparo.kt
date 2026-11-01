package br.com.saniflow.telas

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Icon
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import br.com.saniflow.core.acesso.PermissaoDoAparelho
import br.com.saniflow.core.acesso.ResumoDoPreparo
import br.com.saniflow.core.acesso.SituacaoDaPermissao
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.MarcaSaniflow
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.QuadroDeIcone
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo

/**
 * Preparo do aparelho, logo depois da entrada.
 *
 * Só pede o que é preciso agora — a notificação. Câmera, localização e Bluetooth
 * são pedidos quando a função é usada pela primeira vez, com a tela já
 * explicando por quê. Pedir tudo aqui é a forma mais rápida de perder o acesso à
 * câmera: a pessoa nega em bloco o que não entendeu, e recuperar exige que ela
 * vá aos ajustes do sistema por conta própria.
 *
 * Recusar não tranca a entrada. A pessoa tem uma cozinha para tocar, e o aviso
 * de vencimento continua aparecendo dentro do aplicativo.
 */
@Composable
fun TelaPreparo(aoConcluir: () -> Unit) {
    val cores = LocalCores.current
    val contexto = LocalContext.current

    var situacoes by remember { mutableStateOf(situacoesAtuais(contexto)) }
    var jaPedimos by remember { mutableStateOf(false) }
    val resumo = ResumoDoPreparo(situacoes)

    val pedir = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { concedida ->
        jaPedimos = true
        situacoes = situacoes + (
            PermissaoDoAparelho.NOTIFICACAO to
                if (concedida) SituacaoDaPermissao.CONCEDIDA else SituacaoDaPermissao.RECUSADA
            )
    }

    MolduraDoFormulario(larguraMaxima = 520.dp) {
        Column(
            Modifier.fillMaxSize().background(cores.papel2)
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .verticalScroll(rememberScrollState()).padding(horizontal = Medidas.margem),
            verticalArrangement = Arrangement.Top
        ) {
            Spacer(Modifier.height(Medidas.espacoLongo))
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween) {
                MarcaSaniflow(tamanho = 32.dp, mostrarNome = true)
                QuadroDeIcone(Icons.Outlined.NotificationsActive, TomDeSelo.INFO)
            }
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                "Acompanhe seus prazos",
                style = MaterialTheme.typography.displayMedium,
                color = cores.tinta
            )
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                "Receba avisos de validade e processos. Essa escolha é opcional e pode ser alterada nos ajustes.",
                style = MaterialTheme.typography.bodyMedium,
                color = cores.tinta3
            )

            Spacer(Modifier.height(Medidas.espacoLongo))

            PermissaoDoAparelho.doPreparo.forEach { permissao ->
                val situacao = situacoes[permissao] ?: SituacaoDaPermissao.NAO_PEDIDA
                CartaoDePermissao(permissao, situacao)
                Spacer(Modifier.height(Medidas.espaco))
            }

            Spacer(Modifier.height(Medidas.espacoCurto))

            when {
                resumo.concluido -> {
                    BotaoPrimario(texto = "Começar") { aoConcluir() }
                }

                situacoes[PermissaoDoAparelho.NOTIFICACAO] == SituacaoDaPermissao.BLOQUEADA -> {
                    BotaoPrimario(texto = "Abrir os ajustes do aplicativo") { abrirAjustes(contexto) }
                    Spacer(Modifier.height(Medidas.espaco))
                    BotaoSecundario(texto = "Seguir sem os avisos") { aoConcluir() }
                }

                else -> {
                    BotaoPrimario(texto = "Permitir os avisos") {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            pedir.launch(Manifest.permission.POST_NOTIFICATIONS)
                        } else {
                            // Antes do Android 13 não há caixa de permissão: o que
                            // decide é o interruptor de notificações do aplicativo.
                            situacoes = situacoesAtuais(contexto)
                            if (ResumoDoPreparo(situacoes).concluido) aoConcluir() else abrirAjustes(contexto)
                        }
                    }
                    Spacer(Modifier.height(Medidas.espaco))
                    BotaoSecundario(texto = if (jaPedimos) "Seguir sem os avisos" else "Agora não") {
                        aoConcluir()
                    }
                }
            }

            Spacer(Modifier.height(Medidas.espacoLongo))
    }
    }
}

@Composable
private fun CartaoDePermissao(permissao: PermissaoDoAparelho, situacao: SituacaoDaPermissao) {
    val cores = LocalCores.current
    Column(
        Modifier
            .fillMaxWidth()
            .animateContentSize()
            .clip(RoundedCornerShape(Medidas.raio3))
            .background(cores.papel)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3))
            .padding(Medidas.margem)
    ) {
        Text(permissao.titulo, style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
        Spacer(Modifier.height(6.dp))
        Text(permissao.porque, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)

        if (situacao != SituacaoDaPermissao.NAO_PEDIDA) {
            Spacer(Modifier.height(Medidas.espaco))
            Selo(
                texto = situacao.rotulo,
                tom = when (situacao) {
                    SituacaoDaPermissao.CONCEDIDA -> TomDeSelo.OK
                    SituacaoDaPermissao.BLOQUEADA -> TomDeSelo.CRITICO
                    else -> TomDeSelo.ATENCAO
                }
            )
        }

        if (situacao == SituacaoDaPermissao.RECUSADA || situacao == SituacaoDaPermissao.BLOQUEADA) {
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                permissao.consequenciaSeRecusada,
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3
            )
        }
    }
}

private fun situacoesAtuais(contexto: Context): Map<PermissaoDoAparelho, SituacaoDaPermissao> {
    val concedida =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(contexto, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            NotificationManagerCompat.from(contexto).areNotificationsEnabled()
        }

    return mapOf(
        PermissaoDoAparelho.NOTIFICACAO to
            if (concedida) SituacaoDaPermissao.CONCEDIDA else SituacaoDaPermissao.NAO_PEDIDA
    )
}

private fun abrirAjustes(contexto: Context) {
    contexto.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", contexto.packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    )
}
