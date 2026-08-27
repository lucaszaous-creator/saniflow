import SwiftUI

/// Peças de densidade — a segunda leva de componentes.
///
/// Vieram de uma medida, e não de gosto: os quatro `CartaoDeMetrica` em 2×2
/// ocupam 152pt do topo de Início e de Validades e mostram quatro números. A
/// mesma informação em faixa única ocupa 56pt. Os 96pt que sobram são duas
/// linhas de trabalho a mais antes da primeira rolagem — e a tela existe para
/// mostrar trabalho, não indicador.
///
/// Os cartões continuam no sistema: em tela onde o número é o assunto (fila de
/// impressão, encerramento) `Destaque` e `CartaoDeMetrica` seguem certos.

/// Contadores em faixa única, separados por fio vertical.
///
/// Até quatro contadores; acima disso o rótulo é cortado no aparelho estreito e
/// o componente certo volta a ser o cartão.
struct FaixaDeContadores: View {
    @Environment(\.cores) private var cores

    struct Contador: Identifiable {
        let rotulo: String
        let valor: String
        var cor: Color?
        var aoTocar: (() -> Void)?
        var id: String { rotulo }
    }

    let contadores: [Contador]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Array(contadores.enumerated()), id: \.element.id) { indice, contador in
                if indice > 0 {
                    Rectangle().fill(cores.linha2).frame(width: 1)
                }
                if let aoTocar = contador.aoTocar {
                    Button(action: aoTocar) { celula(contador) }.buttonStyle(.plain)
                } else {
                    celula(contador)
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio2))
        .overlay(RoundedRectangle(cornerRadius: Medidas.raio2).stroke(cores.linha, lineWidth: 1))
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, Medidas.espaco)
    }

    private func celula(_ contador: Contador) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(contador.rotulo.uppercased())
                .font(Tipografia.monoMiudo)
                .tracking(1.2)
                .foregroundStyle(cores.tinta3)
                .lineLimit(1)
            Text(contador.valor)
                .font(Tipografia.monoMedio)
                .foregroundStyle(contador.cor ?? cores.tinta)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(contador.rotulo): \(contador.valor)")
    }
}

/// Régua de faixas de validade — o filtro que substitui os quatro cartões.
///
/// A faixa ativa é marcada por sublinhado de 2pt na cor da própria faixa, e não
/// por preenchimento: preenchido, o filtro pesa como estado do lote e a lista
/// abaixo dele fica com duas fontes de cor disputando a leitura.
struct ReguaDeFaixas: View {
    @Environment(\.cores) private var cores

    struct Faixa: Identifiable {
        let rotulo: String
        let valor: String
        let cor: Color
        var id: String { rotulo }
    }

    let faixas: [Faixa]
    let escolhida: String?
    let aoEscolher: (String) -> Void

    var body: some View {
        HStack(spacing: 0) {
            ForEach(faixas) { faixa in
                let ativa = faixa.rotulo == escolhida
                Button { aoEscolher(faixa.rotulo) } label: {
                    VStack(spacing: 2) {
                        Text(faixa.valor)
                            .font(Tipografia.monoMedio)
                            .foregroundStyle(faixa.cor)
                            .lineLimit(1)
                        Text(faixa.rotulo.uppercased())
                            .font(Tipografia.monoMiudo)
                            .tracking(1.2)
                            .foregroundStyle(cores.tinta3)
                            .lineLimit(1)
                            .minimumScaleFactor(0.85)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 10)
                    .padding(.bottom, 8)
                    .overlay(alignment: .bottom) {
                        Rectangle()
                            .fill(ativa ? faixa.cor : Color.clear)
                            .frame(height: 2)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(ativa ? [.isSelected, .isButton] : .isButton)
            }
        }
        .overlay(alignment: .bottom) { Regua(forte: true) }
    }
}

/// Linha de equipamento com as três colunas alinhadas.
///
/// Nome e faixa à esquerda, leitura em coluna própria à direita, estado pela
/// barra lateral e pelo fundo tonal — no lugar do selo. É a mesma gramática de
/// `LinhaDeValidade`, e por um motivo igual: esta é a outra lista que a cozinha
/// varre de luva, comparando número com número na vertical.
struct LinhaDeEquipamento: View {
    @Environment(\.cores) private var cores

    let nome: String
    let faixa: String
    let leitura: String
    let tom: TomDeSelo

    var body: some View {
        HStack(spacing: 0) {
            Rectangle().fill(frente).frame(width: 3)

            VStack(alignment: .leading, spacing: 1) {
                Text(nome)
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                    .lineLimit(1)
                Text(faixa)
                    .font(Tipografia.monoMiudo)
                    .foregroundStyle(cores.tinta3)
                    .lineLimit(1)
            }
            .padding(.horizontal, Medidas.espaco)
            .padding(.vertical, 6)

            Spacer(minLength: Medidas.espacoCurto)

            Text(leitura)
                .font(Tipografia.monoMedio)
                .foregroundStyle(tom == .neutro ? cores.tinta4 : frente)
                .lineLimit(1)
                .padding(.trailing, Medidas.margem)
        }
        .frame(minHeight: 52)
        .background(fundo)
    }

    private var frente: Color {
        switch tom {
        case .critico: cores.critico
        case .atencao: cores.atencao
        case .info: cores.info
        case .ok: cores.ok
        case .neutro: cores.linha
        }
    }

    private var fundo: Color {
        switch tom {
        case .critico: cores.criticoFundo
        case .atencao: cores.atencaoFundo
        case .info: cores.infoFundo
        case .ok, .neutro: cores.papel
        }
    }
}
