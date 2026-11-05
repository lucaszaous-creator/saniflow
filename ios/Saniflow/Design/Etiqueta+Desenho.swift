import SwiftUI
import SaniflowKit

/// A etiqueta como ela sai da impressora, desenhada na tela.
///
/// O layout é o `.lbl-print` de `site/styles.css`, convertido de rem para
/// ponto: cabeçalho fechado por fio de 2pt, pares rótulo/valor em fio
/// pontilhado, QR de 60pt ao lado do código de barras e o rodapé de normas
/// centrado. Nada aqui é decisão nova — é o material que o cliente viu antes de
/// assinar.
///
/// Tamanhos fixos, e não estilos dinâmicos: a etiqueta é documento de largura
/// conhecida, e texto crescendo dentro dela quebra a linha do lote — que é
/// justamente o que a fiscalização lê. A exceção fica declarada aqui, e não
/// espalhada pelas telas.
struct EtiquetaDesenhada: View {
    @Environment(\.cores) private var cores

    let etiqueta: EtiquetaDeManipulado
    /// Campo com falta sai em crítico na própria etiqueta, e não só na lista.
    var faltas: Set<String> = []

    /// 310pt é a largura do desenho do site; o rolo homologado é de 50 mm.
    static let largura: CGFloat = 310

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .lastTextBaseline) {
                Text(TextosDaEtiqueta.cabecalho)
                    .font(.custom("BricolageGrotesque-SemiBold", fixedSize: 13))
                    .tracking(1.56)
                    .foregroundStyle(cores.tinta)
                Spacer(minLength: 8)
                Text(TextosDaEtiqueta.cabecalhoDaUnidade(etiqueta.nomeDaUnidade))
                    .font(.custom("JetBrainsMono-Regular", fixedSize: 11))
                    .foregroundStyle(cores.tinta3)
                    .lineLimit(1)
            }
            .padding(.bottom, 9)
            .overlay(alignment: .bottom) { Rectangle().fill(cores.tinta).frame(height: 2) }

            Text(etiqueta.nomeDoProduto.uppercased())
                .font(.custom("BricolageGrotesque-SemiBold", fixedSize: 16))
                .tracking(-0.32)
                .foregroundStyle(faltas.contains("produto") ? cores.critico : cores.tinta)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 12)
                .padding(.bottom, 14)

            linha(TextosDaEtiqueta.rotuloManipulacao, etiqueta.linhaDeManipulacao, campo: "manipulacao")
            linha(TextosDaEtiqueta.rotuloValidade, etiqueta.linhaDeValidade, campo: "validade")
            linha(
                TextosDaEtiqueta.rotuloConservacao,
                etiqueta.conservacao.descricaoEtiqueta.uppercased(),
                campo: "conservacao"
            )
            linha(TextosDaEtiqueta.rotuloLote, etiqueta.codigoDoLote, campo: "lote")
            if let quantidade = etiqueta.quantidade {
                linha(TextosDaEtiqueta.rotuloQuantidade, quantidade, campo: "quantidade")
            }
            linha(
                TextosDaEtiqueta.rotuloResponsavel,
                etiqueta.responsavel.uppercased(),
                campo: "responsável"
            )

            HStack(spacing: 13) {
                QrDeRastreio(conteudo: etiqueta.urlDoQr)
                    .frame(width: 60, height: 60)
                CodigoDeBarras(codigo: etiqueta.codigoDoLote)
                    .frame(height: 38)
            }
            .padding(.top, 13)
            .padding(.bottom, 10)

            Regua(forte: true)
            Text(etiqueta.normas)
                .font(.custom("JetBrainsMono-Regular", fixedSize: 11))
                .tracking(0.8)
                .foregroundStyle(cores.tinta)
                .lineLimit(1)
                .frame(maxWidth: .infinity)
                .padding(.top, 8)
        }
        .padding(18)
        .frame(width: Self.largura, alignment: .leading)
        .background(cores.papel)
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio2))
        .overlay(RoundedRectangle(cornerRadius: Medidas.raio2).stroke(cores.linha, lineWidth: 1))
        // Trava o ajuste de texto do iPhone também para quem vier de fora
        // (fonte do sistema, `Tipografia`): a etiqueta é a mesma na tela, no PDF
        // e no rolo, com qualquer tamanho de letra escolhido no aparelho.
        .dynamicTypeSize(.large)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func linha(_ rotulo: String, _ valor: String, campo: String) -> some View {
        let falta = faltas.contains(campo)
        VStack(spacing: 0) {
            HStack(alignment: .lastTextBaseline, spacing: 13) {
                Text(rotulo)
                    .font(.custom("JetBrainsMono-Regular", fixedSize: 10))
                    .tracking(0.6)
                    .foregroundStyle(falta ? cores.critico : cores.tinta3)
                    .lineLimit(1)
                Spacer(minLength: 0)
                // Valor vazio vira travessão: espaço em branco na etiqueta
                // parece falha de impressão, não campo faltando.
                Text(valor.isEmpty ? TextosDaEtiqueta.valorVazio : valor)
                    .font(.custom("JetBrainsMono-Medium", fixedSize: 12))
                    .foregroundStyle(falta ? cores.critico : cores.tinta)
                    .lineLimit(1)
                    .multilineTextAlignment(.trailing)
            }
            .padding(.vertical, 4)
            // Fio pontilhado: é o que separa par de par no desenho do site.
            FioPontilhado()
                .stroke(cores.linha, style: StrokeStyle(lineWidth: 1, dash: [2, 2]))
                .frame(height: 1)
        }
    }
}

private struct FioPontilhado: Shape {
    func path(in rect: CGRect) -> Path {
        var caminho = Path()
        caminho.move(to: CGPoint(x: rect.minX, y: rect.midY))
        caminho.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        return caminho
    }
}

/// Código de barras do lote.
///
/// Desenho, e não fonte de código de barras: a etiqueta impressa recebe o código
/// do dialeto da impressora, e o que a tela precisa é a marca visual que o site
/// mostra no mesmo lugar. Confundir as duas coisas produziria uma tela que
/// promete um código legível por leitor óptico e não entrega.
private struct CodigoDeBarras: View {
    @Environment(\.cores) private var cores
    let codigo: String

    private static let padrao: [(largura: CGFloat, preenche: Bool)] = [
        (2, true), (2, false), (1, true), (4, false), (3, true), (2, false)
    ]

    var body: some View {
        Canvas { contexto, tamanho in
            var x: CGFloat = 0
            while x < tamanho.width {
                for barra in Self.padrao {
                    if barra.preenche, x < tamanho.width {
                        contexto.fill(
                            Path(CGRect(x: x, y: 0, width: barra.largura, height: tamanho.height)),
                            with: .color(cores.tinta)
                        )
                    }
                    x += barra.largura
                }
            }
        }
        .accessibilityLabel("Código de barras do lote " + codigo)
    }
}
