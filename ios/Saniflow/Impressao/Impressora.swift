import CoreBluetooth
import Foundation
import Network
import Observation
import SaniflowKit

/// Caminho até a impressora.
///
/// No iPhone, acessório de terceiro só é alcançável por Bluetooth LE sem
/// participação no programa MFi — o perfil serial clássico exige hardware
/// licenciado pela Apple. Impressora sem LE é usada por Wi-Fi, na porta 9100.
/// Prometer pareamento que o sistema não permite seria vender uma função que
/// trava na cozinha do cliente, então o produto declara os dois caminhos e diz
/// qual serve para cada modelo.
protocol CanalDeImpressora: AnyObject {
    var descricao: String { get }
    var conectado: Bool { get }
    func conectar() async throws
    func enviar(_ bytes: Data) async throws
    func desconectar()
}

enum ErroDeImpressao: LocalizedError {
    case bluetoothIndisponivel
    case naoEncontrada
    case semCaracteristicaDeEscrita
    case tempoEsgotado
    case falhaNoEnvio(String)

    var errorDescription: String? {
        switch self {
        case .bluetoothIndisponivel:
            "O Bluetooth do aparelho está desligado ou sem permissão."
        case .naoEncontrada:
            "A impressora não foi encontrada. Confira se está ligada e ao alcance."
        case .semCaracteristicaDeEscrita:
            "Esta impressora não expõe um canal de escrita reconhecido."
        case .tempoEsgotado:
            "A impressora não respondeu a tempo."
        case let .falhaNoEnvio(motivo):
            "Falha ao enviar para a impressora: \(motivo)"
        }
    }
}

/// Impressora Bluetooth LE.
///
/// A varredura procura o serviço de porta serial que a maioria das térmicas com
/// LE expõe. Modelo que não anuncia serviço conhecido aparece na lista mesmo
/// assim, marcado como não homologado: recusar impressora não catalogada travaria
/// a cozinha por causa de um identificador que ninguém previu.
@Observable
final class ImpressoraBluetooth: NSObject, CanalDeImpressora {

    /// Serviços de porta serial usados pelas térmicas mais comuns.
    ///
    /// Não são identificadores da Saniflow: `FFE0` e `FF00` são convenções de
    /// fabricante de módulo BLE, e `18F0` é o serviço da Zebra.
    ///
    /// `nonisolated(unsafe)` porque `CBUUID` não é declarado `Sendable`, e a
    /// lista é constante: três identificadores criados uma vez e só lidos.
    nonisolated(unsafe) private static let servicosConhecidos: [CBUUID] = [
        CBUUID(string: "FFE0"),
        CBUUID(string: "FF00"),
        CBUUID(string: "18F0")
    ]

    private var central: CBCentralManager!
    private var periferico: CBPeripheral?
    private var caracteristicaDeEscrita: CBCharacteristic?

    private var aguardandoLigar: CheckedContinuation<Void, Error>?
    private var aguardandoConexao: CheckedContinuation<Void, Error>?
    private var aguardandoEscrita: CheckedContinuation<Void, Error>?

    private(set) var encontradas: [ImpressoraEncontrada] = []
    private(set) var procurando = false

    let enderecoDesejado: UUID?
    let descricao: String

    var conectado: Bool { periferico?.state == .connected && caracteristicaDeEscrita != nil }

    init(identificador: UUID?, descricao: String) {
        self.enderecoDesejado = identificador
        self.descricao = descricao
        super.init()
        central = CBCentralManager(delegate: self, queue: .main)
    }

    struct ImpressoraEncontrada: Identifiable, Hashable {
        let id: UUID
        let nome: String
        let modelo: ModeloDeImpressora?

        var homologada: Bool { modelo?.homologado == true }
    }

    // MARK: - Descoberta

    func procurar() {
        guard central.state == .poweredOn else { return }
        encontradas.removeAll()
        procurando = true
        // A varredura sem filtro encontra também as que não anunciam serviço
        // conhecido; o reconhecimento pelo nome resolve o resto.
        central.scanForPeripherals(withServices: nil, options: nil)

        Task { @MainActor in
            try? await Task.sleep(for: .seconds(8))
            self.pararDeProcurar()
        }
    }

    func pararDeProcurar() {
        central.stopScan()
        procurando = false
    }

    // MARK: - Conexão e envio

    func conectar() async throws {
        guard central.state == .poweredOn else { throw ErroDeImpressao.bluetoothIndisponivel }
        guard let identificador = enderecoDesejado else { throw ErroDeImpressao.naoEncontrada }

        guard let alvo = central.retrievePeripherals(withIdentifiers: [identificador]).first else {
            throw ErroDeImpressao.naoEncontrada
        }

        periferico = alvo
        alvo.delegate = self

        try await withThrowingTaskGroup(of: Void.self) { grupo in
            grupo.addTask { @MainActor in
                try await withCheckedThrowingContinuation { continuacao in
                    self.aguardandoConexao = continuacao
                    self.central.connect(alvo, options: nil)
                }
            }
            grupo.addTask {
                try await Task.sleep(for: .seconds(12))
                throw ErroDeImpressao.tempoEsgotado
            }
            try await grupo.next()
            grupo.cancelAll()
        }
    }

    /// Envia em blocos, respeitando o tamanho máximo que o periférico aceita.
    ///
    /// O buffer de uma térmica portátil é pequeno; despejar quarenta etiquetas de
    /// uma vez faz a impressora descartar o excedente em silêncio e sair meio lote
    /// impresso — o pior resultado possível, porque parece sucesso.
    func enviar(_ bytes: Data) async throws {
        guard let periferico, let caracteristica = caracteristicaDeEscrita else {
            throw ErroDeImpressao.semCaracteristicaDeEscrita
        }

        let comResposta = caracteristica.properties.contains(.write)
        let tipo: CBCharacteristicWriteType = comResposta ? .withResponse : .withoutResponse
        let tamanhoMaximo = periferico.maximumWriteValueLength(for: tipo)
        let bloco = max(20, min(tamanhoMaximo, 182))

        var deslocamento = 0
        while deslocamento < bytes.count {
            let fim = min(deslocamento + bloco, bytes.count)
            let pedaco = bytes[deslocamento..<fim]

            if comResposta {
                try await withCheckedThrowingContinuation { continuacao in
                    aguardandoEscrita = continuacao
                    periferico.writeValue(Data(pedaco), for: caracteristica, type: .withResponse)
                }
            } else {
                periferico.writeValue(Data(pedaco), for: caracteristica, type: .withoutResponse)
                // Sem confirmação, o controle de fluxo é nosso: uma pausa curta
                // evita estourar o buffer da impressora.
                try await Task.sleep(for: .milliseconds(24))
            }
            deslocamento = fim
        }
    }

    func desconectar() {
        if let periferico { central.cancelPeripheralConnection(periferico) }
        periferico = nil
        caracteristicaDeEscrita = nil
    }
}

extension ImpressoraBluetooth: CBCentralManagerDelegate {

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        if central.state == .poweredOn {
            aguardandoLigar?.resume()
        } else {
            aguardandoLigar?.resume(throwing: ErroDeImpressao.bluetoothIndisponivel)
        }
        aguardandoLigar = nil
    }

    func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        let nome = peripheral.name
            ?? (advertisementData[CBAdvertisementDataLocalNameKey] as? String)
            ?? ""
        guard !nome.isEmpty else { return }
        guard !encontradas.contains(where: { $0.id == peripheral.identifier }) else { return }

        encontradas.append(
            ImpressoraEncontrada(
                id: peripheral.identifier,
                nome: nome,
                modelo: ModeloDeImpressora.reconhecer(nome)
            )
        )
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        peripheral.discoverServices(Self.servicosConhecidos)
    }

    func centralManager(
        _ central: CBCentralManager,
        didFailToConnect peripheral: CBPeripheral,
        error: Error?
    ) {
        aguardandoConexao?.resume(
            throwing: ErroDeImpressao.falhaNoEnvio(error?.localizedDescription ?? "conexão recusada")
        )
        aguardandoConexao = nil
    }
}

extension ImpressoraBluetooth: CBPeripheralDelegate {

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard let servicos = peripheral.services, !servicos.isEmpty else {
            // Serviço conhecido não encontrado: procura em tudo o que o
            // periférico expõe antes de desistir.
            peripheral.discoverServices(nil)
            return
        }
        for servico in servicos {
            peripheral.discoverCharacteristics(nil, for: servico)
        }
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didDiscoverCharacteristicsFor service: CBService,
        error: Error?
    ) {
        let escrivel = service.characteristics?.first {
            $0.properties.contains(.write) || $0.properties.contains(.writeWithoutResponse)
        }

        if let escrivel {
            caracteristicaDeEscrita = escrivel
            aguardandoConexao?.resume()
            aguardandoConexao = nil
        } else if service == peripheral.services?.last {
            aguardandoConexao?.resume(throwing: ErroDeImpressao.semCaracteristicaDeEscrita)
            aguardandoConexao = nil
        }
    }

    func peripheral(
        _ peripheral: CBPeripheral,
        didWriteValueFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        if let error {
            aguardandoEscrita?.resume(throwing: ErroDeImpressao.falhaNoEnvio(error.localizedDescription))
        } else {
            aguardandoEscrita?.resume()
        }
        aguardandoEscrita = nil
    }
}

/// Impressora de rede: porta 9100, o padrão de fato das térmicas com Wi-Fi.
final class ImpressoraDeRede: CanalDeImpressora {

    private let host: NWEndpoint.Host
    private let porta: NWEndpoint.Port
    private var conexao: NWConnection?

    let descricao: String
    var conectado: Bool { conexao?.state == .ready }

    init?(host: String, porta: UInt16 = 9100, descricao: String) {
        guard let porta = NWEndpoint.Port(rawValue: porta) else { return nil }
        self.host = NWEndpoint.Host(host)
        self.porta = porta
        self.descricao = descricao
    }

    func conectar() async throws {
        let nova = NWConnection(host: host, port: porta, using: .tcp)
        conexao = nova

        try await withCheckedThrowingContinuation { (continuacao: CheckedContinuation<Void, Error>) in
            let uma = RetomadaUnica()
            nova.stateUpdateHandler = { estado in
                switch estado {
                case .ready:
                    if uma.primeira() { continuacao.resume() }
                case let .failed(erro):
                    if uma.primeira() {
                        continuacao.resume(
                            throwing: ErroDeImpressao.falhaNoEnvio(erro.localizedDescription)
                        )
                    }
                case .cancelled:
                    if uma.primeira() { continuacao.resume(throwing: ErroDeImpressao.tempoEsgotado) }
                default:
                    break
                }
            }
            nova.start(queue: .global(qos: .userInitiated))
        }
    }

    func enviar(_ bytes: Data) async throws {
        guard let conexao else { throw ErroDeImpressao.naoEncontrada }

        try await withCheckedThrowingContinuation { (continuacao: CheckedContinuation<Void, Error>) in
            conexao.send(
                content: bytes,
                completion: .contentProcessed { erro in
                    if let erro {
                        continuacao.resume(throwing: ErroDeImpressao.falhaNoEnvio(erro.localizedDescription))
                    } else {
                        continuacao.resume()
                    }
                }
            )
        }
    }

    func desconectar() {
        conexao?.cancel()
        conexao = nil
    }
}

/// Deixa passar uma vez só, e é atômica ao fazê-lo.
///
/// `CheckedContinuation` derruba o processo se for retomada duas vezes, e o
/// `stateUpdateHandler` da `NWConnection` roda na fila da conexão: ler uma
/// `var` capturada, decidir, e só então escrevê-la deixa uma janela entre a
/// leitura e a escrita. Era o que `SWIFT_STRICT_CONCURRENCY: complete` acusava,
/// e o compilador estava certo — não era só formalidade.
///
/// `@unchecked Sendable` porque a segurança vem da trava, e não do tipo: é o
/// caso em que a anotação diz a verdade.
private final class RetomadaUnica: @unchecked Sendable {
    private let trava = NSLock()
    private var usada = false

    /// `true` só para quem chegar primeiro.
    func primeira() -> Bool {
        trava.lock()
        defer { trava.unlock() }
        if usada { return false }
        usada = true
        return true
    }
}
