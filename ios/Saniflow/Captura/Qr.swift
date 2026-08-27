import CoreImage.CIFilterBuiltins
import SwiftUI
import SaniflowKit

/// QR de rastreio.
///
/// A impressora desenha o seu próprio QR a partir do dado — é mais nítido em
/// térmica que uma imagem enviada como bitmap. Este gerador serve à tela: a
/// pré-visualização da etiqueta e a apresentação do código quando não há
/// impressora por perto e alguém precisa ler o lote com outro aparelho.
struct QrDeRastreio: View {
    let conteudo: String

    var body: some View {
        // Sem destino — o caso da prévia, antes de o lote existir — o espaço fica
        // em branco em vez de mostrar um código que não leva a lugar nenhum.
        if conteudo.isEmpty {
            Color.clear
        } else if let imagem = Qr.imagem(de: conteudo) {
            Image(uiImage: imagem)
                .interpolation(.none)
                .resizable()
                .scaledToFit()
                .background(Color.white)
                .accessibilityLabel("QR de rastreio do lote")
        } else {
            Color.clear
        }
    }
}

enum Qr {

    /// O contexto é criado uma vez e reusado.
    ///
    /// `nonisolated(unsafe)` porque `CIContext` não é declarado `Sendable`, e a
    /// Apple documenta que ele é seguro entre threads — várias podem usar o
    /// mesmo contexto. Criar um a cada QR seria caro de verdade: o contexto
    /// carrega o pipeline de renderização, e a tela de prévia desenha um QR a
    /// cada recomposição.
    nonisolated(unsafe) private static let contexto = CIContext()

    static func imagem(de conteudo: String, lado: CGFloat = 512) -> UIImage? {
        let filtro = CIFilter.qrCodeGenerator()
        filtro.message = Data(conteudo.utf8)
        // Nível M: sobrevive a etiqueta suja de gordura sem inflar o código.
        filtro.correctionLevel = "M"

        guard let saida = filtro.outputImage else { return nil }

        let escala = lado / saida.extent.width
        let ampliada = saida.transformed(by: CGAffineTransform(scaleX: escala, y: escala))

        guard let cgImagem = contexto.createCGImage(ampliada, from: ampliada.extent) else {
            return nil
        }
        return UIImage(cgImage: cgImagem)
    }

    /// Extrai o id do lote de um QR lido.
    ///
    /// Aceita a URL completa e também o id cru, porque um QR pode chegar por
    /// caminhos diferentes: a câmera do sistema entrega a URL, um leitor externo
    /// às vezes entrega só o texto.
    static func lote(de conteudoLido: String) -> Id? {
        let texto = conteudoLido.trimmingCharacters(in: .whitespacesAndNewlines)
        let prefixo = EtiquetaDeManipulado.baseDoQr

        if texto.hasPrefix(prefixo) {
            let identificador = String(texto.dropFirst(prefixo.count))
            return identificador.isEmpty ? nil : Id(identificador)
        }
        if let faixa = texto.range(of: "/l/", options: .backwards) {
            let identificador = String(texto[faixa.upperBound...])
            return identificador.isEmpty ? nil : Id(identificador)
        }
        if !texto.isEmpty, !texto.contains(" ") { return Id(texto) }
        return nil
    }
}
