import PDFKit
import SwiftUI

struct ArquivoParaPrevia: Identifiable {
    let id = UUID()
    let url: URL
}

struct PreviaDeDocumento: UIViewRepresentable {
    let url: URL
    func makeUIView(context: Context) -> PDFView {
        let vista = PDFView()
        vista.autoScales = true
        vista.document = PDFDocument(url: url)
        return vista
    }
    func updateUIView(_ vista: PDFView, context: Context) {
        if vista.document?.documentURL != url { vista.document = PDFDocument(url: url) }
    }
}
