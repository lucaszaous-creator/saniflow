package br.com.saniflow.impressao

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import br.com.saniflow.core.etiqueta.Dialeto
import br.com.saniflow.core.etiqueta.ModeloDeImpressora
import br.com.saniflow.core.etiqueta.Transporte
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID

/**
 * Caminho até a impressora.
 *
 * O aplicativo não conhece marca: conhece um canal por onde passam bytes e um
 * dialeto que os produz. Trocar Zebra por Elgin muda o dialeto; trocar Bluetooth
 * por Wi-Fi muda o transporte. Nenhuma das duas trocas obriga a mexer na tela de
 * etiquetagem.
 */
interface CanalDeImpressora : AutoCloseable {
    val descricao: String
    suspend fun conectar()
    suspend fun enviar(bytes: ByteArray)
    val conectado: Boolean
}

/**
 * Bluetooth clássico via perfil de porta serial.
 *
 * É o caminho que quase toda impressora térmica portátil expõe. O UUID abaixo é
 * o do SPP, padronizado — não é um identificador da Saniflow nem do fabricante.
 */
class CanalBluetooth(
    private val contexto: Context,
    private val endereco: String,
    override val descricao: String
) : CanalDeImpressora {

    private var socket: BluetoothSocket? = null
    private var saida: OutputStream? = null

    override val conectado: Boolean get() = socket?.isConnected == true

    @SuppressLint("MissingPermission")
    override suspend fun conectar() = withContext(Dispatchers.IO) {
        require(temPermissao(contexto)) { "Permissão de Bluetooth não concedida" }

        val adaptador = adaptador(contexto) ?: error("Este aparelho não tem Bluetooth")
        check(adaptador.isEnabled) { "O Bluetooth do aparelho está desligado" }

        val dispositivo: BluetoothDevice = adaptador.getRemoteDevice(endereco)

        // A descoberta em curso derruba a taxa de transferência do socket e é a
        // causa mais comum de lote de etiquetas que trava na décima terceira.
        if (adaptador.isDiscovering) adaptador.cancelDiscovery()

        val novo = runCatching {
            dispositivo.createRfcommSocketToServiceRecord(SPP)
        }.getOrElse { throw IOException("Não foi possível abrir o canal com a impressora", it) }

        runCatching { novo.connect() }.getOrElse { erro ->
            runCatching { novo.close() }
            throw IOException("A impressora não respondeu ao pareamento", erro)
        }

        socket = novo
        saida = novo.outputStream
    }

    override suspend fun enviar(bytes: ByteArray) = withContext(Dispatchers.IO) {
        val fluxo = saida ?: error("Canal não conectado")
        /*
         * Envio em blocos com pausa curta.
         *
         * O buffer de uma térmica portátil é pequeno; despejar quarenta etiquetas
         * de uma vez faz a impressora descartar o excedente em silêncio e sair
         * meio lote impresso — o pior resultado possível, porque parece sucesso.
         */
        var deslocamento = 0
        while (deslocamento < bytes.size) {
            val tamanho = minOf(BLOCO, bytes.size - deslocamento)
            fluxo.write(bytes, deslocamento, tamanho)
            fluxo.flush()
            deslocamento += tamanho
            if (deslocamento < bytes.size) Thread.sleep(PAUSA_ENTRE_BLOCOS)
        }
    }

    override fun close() {
        runCatching { saida?.flush() }
        runCatching { socket?.close() }
        saida = null
        socket = null
    }

    private companion object {
        /** Serial Port Profile — identificador padronizado do Bluetooth. */
        val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
        const val BLOCO = 512
        const val PAUSA_ENTRE_BLOCOS = 40L
    }
}

/** Impressora de rede: porta 9100, o padrão de fato das térmicas com Wi-Fi. */
class CanalDeRede(
    private val host: String,
    private val porta: Int = 9100,
    override val descricao: String
) : CanalDeImpressora {

    private var socket: Socket? = null

    override val conectado: Boolean get() = socket?.isConnected == true && socket?.isClosed == false

    override suspend fun conectar() = withContext(Dispatchers.IO) {
        val novo = Socket()
        novo.connect(InetSocketAddress(host, porta), TEMPO_LIMITE)
        novo.soTimeout = TEMPO_LIMITE
        socket = novo
    }

    override suspend fun enviar(bytes: ByteArray) = withContext(Dispatchers.IO) {
        val fluxo = socket?.getOutputStream() ?: error("Canal não conectado")
        fluxo.write(bytes)
        fluxo.flush()
    }

    override fun close() {
        runCatching { socket?.close() }
        socket = null
    }

    private companion object {
        const val TEMPO_LIMITE = 8_000
    }
}

/** Impressora pareada e reconhecida pelo aplicativo. */
data class ImpressoraPareada(
    val endereco: String,
    val nome: String,
    val modelo: ModeloDeImpressora,
    val transporte: Transporte
)

/**
 * Descoberta de impressora.
 *
 * Lista o que já está pareado no sistema em vez de varrer o ambiente. Parear é
 * tarefa do Android e a pessoa já fez isso uma vez; repetir a varredura dentro do
 * aplicativo só acrescenta uma tela que pode falhar.
 */
object Impressoras {

    @SuppressLint("MissingPermission")
    fun pareadas(contexto: Context): List<ImpressoraPareada> {
        if (!temPermissao(contexto)) return emptyList()
        val adaptador = adaptador(contexto) ?: return emptyList()
        if (!adaptador.isEnabled) return emptyList()

        return adaptador.bondedDevices.orEmpty().mapNotNull { dispositivo ->
            val nome = runCatching { dispositivo.name }.getOrNull() ?: return@mapNotNull null
            val modelo = reconhecer(nome) ?: return@mapNotNull null
            ImpressoraPareada(
                endereco = dispositivo.address,
                nome = nome,
                modelo = modelo,
                transporte = Transporte.BLUETOOTH_CLASSICO
            )
        }
    }

    /**
     * Reconhece o modelo pelo nome anunciado no Bluetooth.
     *
     * Modelo desconhecido não é recusado: cai em ESC/POS, que é o dialeto mais
     * difundido, e a tela avisa que a impressora não é homologada. Recusar
     * impressora não catalogada travaria a cozinha por causa de um nome que
     * ninguém previu.
     */
    fun reconhecer(nomeAnunciado: String): ModeloDeImpressora? {
        val nome = nomeAnunciado.uppercase()
        ModeloDeImpressora.HOMOLOGADOS.forEach { modelo ->
            val chave = modelo.modelo.uppercase().replace(" ", "")
            if (nome.replace(" ", "").contains(chave)) return modelo
        }
        return when {
            nome.contains("ZEBRA") || nome.startsWith("ZD") || nome.startsWith("ZQ") ->
                ModeloDeImpressora.ZEBRA_ZD220.copy(modelo = nomeAnunciado, homologado = false)
            nome.contains("ARGOX") || nome.startsWith("OS-") ->
                ModeloDeImpressora.ARGOX_OS214.copy(modelo = nomeAnunciado, homologado = false)
            nome.contains("BROTHER") || nome.startsWith("RJ-") || nome.startsWith("QL-") ->
                ModeloDeImpressora.BROTHER_RJ2050.copy(modelo = nomeAnunciado, homologado = false)
            nome.contains("ELGIN") || nome.contains("PRINTER") || nome.contains("POS") ->
                ModeloDeImpressora.ELGIN_L42PRO.copy(modelo = nomeAnunciado, homologado = false)
            else -> null
        }
    }

    fun dialetoDe(nome: String): Dialeto =
        reconhecer(nome)?.dialeto ?: Dialeto.ESC_POS
}

@Suppress("DEPRECATION")
private fun adaptador(contexto: Context): BluetoothAdapter? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (contexto.getSystemService(Context.BLUETOOTH_SERVICE) as? android.bluetooth.BluetoothManager)?.adapter
    } else {
        BluetoothAdapter.getDefaultAdapter()
    }

private fun temPermissao(contexto: Context): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        ContextCompat.checkSelfPermission(contexto, Manifest.permission.BLUETOOTH_CONNECT) ==
            PackageManager.PERMISSION_GRANTED
    } else {
        @Suppress("DEPRECATION")
        ContextCompat.checkSelfPermission(contexto, Manifest.permission.BLUETOOTH) ==
            PackageManager.PERMISSION_GRANTED
    }
