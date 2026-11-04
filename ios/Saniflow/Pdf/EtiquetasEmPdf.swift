import SwiftUI
import SaniflowKit

/// As etiquetas do Etiquetar num PDF só, uma por página, no tamanho do rolo.
///
/// O desenho é o mesmo da prévia (`EtiquetaDesenhada`), redimensionado para
/// caber na página: o iPhone imprime pelo AirPrint ou compartilha o arquivo com
/// o aplicativo da impressora, e a etiqueta que sai é a que a pessoa conferiu.
@MainActor
enum EtiquetasEmPdf {
    /// Tamanhos de rolo oferecidos, os mesmos do portal e do Android.
    enum Formato: String, CaseIterable, Hashable {
        case de60x40, de100x50

        var rotulo: String { self == .de60x40 ? "60 × 40 mm" : "100 × 50 mm" }
        var milimetros: (largura: Double, altura: Double) { self == .de60x40 ? (60, 40) : (100, 50) }
    }

    struct Item {
        let etiqueta: EtiquetaDeManipulado
        let copias: Int
    }

    static func gerar(_ itens: [Item], formato: Formato) -> Data? {
        let pontosPorMm = 72.0 / 25.4
        var pagina = CGRect(x: 0, y: 0,
            width: formato.milimetros.largura * pontosPorMm, height: formato.milimetros.altura * pontosPorMm)
        let dados = NSMutableData()
        guard let consumidor = CGDataConsumer(data: dados as CFMutableData),
              let pdf = CGContext(consumer: consumidor, mediaBox: &pagina, nil) else { return nil }
        let margem = 2 * pontosPorMm
        for item in itens where item.copias > 0 {
            let desenho = ImageRenderer(content:
                EtiquetaDesenhada(etiqueta: item.etiqueta)
                    .padding(6)
                    .background(Color.white)
                    .environment(\.cores, CoresSaniflow.claras)
                    .environment(\.colorScheme, .light)
            )
            for _ in 0..<item.copias {
                pdf.beginPDFPage(nil)
                desenho.render { tamanho, desenhar in
                    guard tamanho.width > 0, tamanho.height > 0 else { return }
                    let escala = min((pagina.width - 2 * margem) / tamanho.width, (pagina.height - 2 * margem) / tamanho.height)
                    pdf.saveGState()
                    pdf.translateBy(x: (pagina.width - tamanho.width * escala) / 2, y: (pagina.height - tamanho.height * escala) / 2)
                    pdf.scaleBy(x: escala, y: escala)
                    desenhar(pdf)
                    pdf.restoreGState()
                }
                pdf.endPDFPage()
            }
        }
        pdf.closePDF()
        return dados as Data
    }
}
