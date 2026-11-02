package br.com.saniflow.telas

import android.content.ActivityNotFoundException
import android.content.Context
import android.net.Uri
import android.widget.Toast
import androidx.activity.result.ActivityResultLauncher

/**
 * Abre a câmera do aparelho para a foto da evidência.
 *
 * A câmera é opcional no manifesto (o app instala em tablet sem câmera), então
 * pode não haver app de câmera para atender o pedido: em vez de fechar o app,
 * avisa a pessoa e devolve false, para a tela limpar o caminho pendente.
 */
fun abrirCamera(contexto: Context, camera: ActivityResultLauncher<Uri>, destino: Uri): Boolean =
    try {
        camera.launch(destino)
        true
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(contexto, "Este aparelho não tem câmera. Anexe a foto por um celular com câmera.", Toast.LENGTH_LONG).show()
        false
    }
