import CoreLocation
import PhotosUI
import SwiftUI
import UIKit
import SaniflowKit

/// Foto de não conformidade com data, hora e coordenada gravadas na imagem.
///
/// O carimbo é desenhado nos pixels, não só nos metadados EXIF. Metadado se perde
/// quando a imagem passa por aplicativo de mensagem, é recortada ou reexportada —
/// e é exatamente esse trajeto que a foto costuma fazer antes de virar anexo de um
/// processo. O que está desenhado na imagem viaja com ela.
///
/// O carimbo não é prova criptográfica e o produto não afirma que é: a garantia de
/// integridade vem da trilha de auditoria, que guarda o mesmo par de data e
/// coordenada no servidor no momento da captura.
@MainActor
final class CapturaComCarimbo: NSObject {

    private let localizacao = CLLocationManager()
    private var aguardandoPosicao: CheckedContinuation<Coordenada?, Never>?

    override init() {
        super.init()
        localizacao.delegate = self
        localizacao.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    }

    struct Resultado {
        let anexo: Anexo
        let imagem: UIImage
    }

    func carimbar(
        _ original: UIImage,
        capturadoEm: Date = .now,
        onde: Coordenada?,
        rotuloDaUnidade: String
    ) -> Resultado? {
        let comCarimbo = desenharCarimbo(
            em: original, capturadoEm: capturadoEm, onde: onde, rotuloDaUnidade: rotuloDaUnidade
        )

        let identificador = Id.novo()
        let destino = Anexos.url(de: identificador)

        guard let dados = comCarimbo.jpegData(compressionQuality: 0.88) else { return nil }
        do { try dados.write(to: destino, options: [.atomic, .completeFileProtection]) }
        catch { return nil }

        return Resultado(
            anexo: Anexo(
                id: identificador,
                caminhoLocal: destino.path(percentEncoded: false),
                capturadoEm: capturadoEm,
                onde: onde
            ),
            imagem: comCarimbo
        )
    }

    private func desenharCarimbo(
        em original: UIImage,
        capturadoEm: Date,
        onde: Coordenada?,
        rotuloDaUnidade: String
    ) -> UIImage {
        let tamanho = original.size
        let renderizador = UIGraphicsImageRenderer(size: tamanho)

        return renderizador.image { contexto in
            original.draw(in: CGRect(origin: .zero, size: tamanho))

            let linhas = [
                "SANIFLOW · " + rotuloDaUnidade.uppercased(),
                FormatoBr.completo(capturadoEm),
                onde?.rotulo
            ].compactMap { $0 }

            // O corpo do texto acompanha a largura da foto: carimbo fixo em pontos
            // fica ilegível num sensor de 12 MP e gigante numa foto reduzida.
            let corpo = min(max(tamanho.width * 0.028, 18), 64)
            let margem = corpo * 0.7
            let alturaDaFaixa = margem * 2 + corpo * CGFloat(linhas.count) * 1.35
            let topo = tamanho.height - alturaDaFaixa

            contexto.cgContext.setFillColor(UIColor.black.withAlphaComponent(0.67).cgColor)
            contexto.cgContext.fill(
                CGRect(x: 0, y: topo, width: tamanho.width, height: alturaDaFaixa)
            )

            let atributos: [NSAttributedString.Key: Any] = [
                .font: UIFont.monospacedSystemFont(ofSize: corpo, weight: .bold),
                .foregroundColor: UIColor.white
            ]

            var y = topo + margem
            for linha in linhas {
                (linha as NSString).draw(at: CGPoint(x: margem, y: y), withAttributes: atributos)
                y += corpo * 1.35
            }
        }
    }

    /// Coordenada da captura.
    ///
    /// Espera no máximo oito segundos e desiste. Uma foto sem coordenada continua
    /// sendo evidência válida — o carimbo mostra data e hora, e a trilha registra
    /// que a localização não estava disponível. Travar a vistoria esperando o GPS
    /// pegar sinal dentro de uma câmara fria é que não serve a ninguém.
    func coordenadaAtual() async -> Coordenada? {
        guard temPermissaoDeLocalizacao else {
            localizacao.requestWhenInUseAuthorization()
            return nil
        }

        return await withTaskGroup(of: Coordenada?.self) { grupo in
            grupo.addTask { @MainActor in
                await withCheckedContinuation { continuacao in
                    self.aguardandoPosicao = continuacao
                    self.localizacao.requestLocation()
                }
            }
            grupo.addTask {
                try? await Task.sleep(for: .seconds(8))
                return nil
            }

            let primeira = await grupo.next() ?? nil
            grupo.cancelAll()
            return primeira
        }
    }

    var temPermissaoDeLocalizacao: Bool {
        switch localizacao.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: true
        default: false
        }
    }

    func pedirPermissaoDeLocalizacao() {
        localizacao.requestWhenInUseAuthorization()
    }
}

extension CapturaComCarimbo: CLLocationManagerDelegate {

    nonisolated func locationManager(
        _ manager: CLLocationManager,
        didUpdateLocations locations: [CLLocation]
    ) {
        let posicao = locations.last.map {
            Coordenada(
                latitude: $0.coordinate.latitude,
                longitude: $0.coordinate.longitude,
                precisaoEmMetros: $0.horizontalAccuracy
            )
        }
        Task { @MainActor in
            aguardandoPosicao?.resume(returning: posicao)
            aguardandoPosicao = nil
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in
            aguardandoPosicao?.resume(returning: nil)
            aguardandoPosicao = nil
        }
    }
}

/// Câmera do sistema, apresentada como folha.
///
/// Usa `UIImagePickerController` em vez de uma sessão própria de `AVFoundation`:
/// o produto precisa de uma foto boa e previsível, e a câmera do sistema já
/// resolve foco, exposição e HDR melhor do que valeria reimplementar.
struct CameraDoSistema: UIViewControllerRepresentable {
    let aoCapturar: (UIImage) -> Void
    @Environment(\.dismiss) private var fechar

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let controlador = UIImagePickerController()
        controlador.sourceType = UIImagePickerController.isSourceTypeAvailable(.camera)
            ? .camera
            : .photoLibrary
        controlador.delegate = context.coordinator
        return controlador
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordenador { Coordenador(self) }

    final class Coordenador: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let pai: CameraDoSistema

        init(_ pai: CameraDoSistema) { self.pai = pai }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            if let imagem = info[.originalImage] as? UIImage { pai.aoCapturar(imagem) }
            pai.fechar()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            pai.fechar()
        }
    }
}
