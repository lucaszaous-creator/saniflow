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

/// Contadores em faixa única, separados por fio vertical, num cartão do padrão.
///
/// Até quatro contadores; acima disso o rótulo é cortado no aparelho estreito e
/// o componente certo volta a ser o cartão.
struct FaixaDeContadores: View {
    @Environment(\.cores) private var cores
    @Environment(\.dynamicTypeSize) private var tamanhoDoTexto

    struct Contador: Identifiable {
        let rotulo: String
        let valor: String
        var cor: Color?
        var aoTocar: (() -> Void)?
        var id: String { rotulo }
    }

    let contadores: [Contador]

    var body: some View {
        // Com letra grande, quatro colunas cortariam o rótulo: cada contador
        // vira uma linha, rótulo à esquerda e número à direita.
        let empilhado = tamanhoDoTexto.isAccessibilitySize
        let layout = empilhado ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 0))
        layout {
            ForEach(Array(contadores.enumerated()), id: \.element.id) { indice, contador in
                if indice > 0 {
                    if empilhado {
                        Rectangle().fill(cores.linha2).frame(height: 1)
                    } else {
                        Rectangle().fill(cores.linha2).frame(width: 1)
                    }
                }
                if let aoTocar = contador.aoTocar {
                    Button(action: aoTocar) { celula(contador, empilhado: empilhado) }.buttonStyle(.plain)
                } else {
                    celula(contador, empilhado: empilhado)
                }
            }
        }
        .background(cores.papel)
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous)
                .stroke(cores.linha, lineWidth: 1)
        )
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, Medidas.espaco)
    }

    private func celula(_ contador: Contador, empilhado: Bool) -> some View {
        let layout = empilhado
            ? AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Medidas.espaco))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
        return layout {
            Text(contador.rotulo)
                .font(Tipografia.rotulo)
                .foregroundStyle(cores.tinta2)
                .lineLimit(empilhado ? nil : 1)
                .minimumScaleFactor(empilhado ? 1 : 0.85)
            if empilhado { Spacer(minLength: 0) }
            Text(contador.valor)
                .font(Tipografia.titulo)
                .tracking(Tipografia.apertado(26))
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
/// A faixa ativa é marcada por sublinhado de 3pt na cor da própria faixa, e não
/// por preenchimento: preenchido, o filtro pesa como estado do lote e a lista
/// abaixo dele fica com duas fontes de cor disputando a leitura. O conjunto vai
/// num cartão do padrão, com o número em Bricolage.
struct ReguaDeFaixas: View {
    @Environment(\.cores) private var cores
    @Environment(\.dynamicTypeSize) private var tamanhoDoTexto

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
        // Quatro faixas lado a lado no tamanho comum; duas por linha com letra
        // grande, para o rótulo ("48 h", "7 dias") não sair cortado.
        let colunas = tamanhoDoTexto.isAccessibilitySize ? 2 : max(faixas.count, 1)
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: colunas), spacing: 0) {
            ForEach(faixas) { faixa in
                let ativa = faixa.rotulo == escolhida
                Button { aoEscolher(faixa.rotulo) } label: {
                    VStack(spacing: 2) {
                        Text(faixa.valor)
                            .font(Tipografia.titulo)
                            .tracking(Tipografia.apertado(26))
                            .foregroundStyle(faixa.cor)
                            .lineLimit(1)
                        Text(faixa.rotulo)
                            .font(Tipografia.selo)
                            .foregroundStyle(ativa ? cores.tinta : cores.tinta3)
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                    }
                    .padding(.vertical, 4)
                    .frame(maxWidth: .infinity)
                    .frame(minHeight: Medidas.alvoDeToque + 8)
                    .padding(.horizontal, 2)
                    .overlay(alignment: .bottom) {
                        Capsule()
                            .fill(ativa ? faixa.cor : Color.clear)
                            .frame(height: 3)
                            .padding(.horizontal, Medidas.espaco)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(faixa.rotulo): \(faixa.valor)")
                .accessibilityHint(ativa ? "Toque de novo para ver todos" : "Mostra só esta faixa")
                .accessibilityAddTraits(ativa ? [.isSelected, .isButton] : .isButton)
            }
        }
        .padding(.vertical, 4)
        .background(cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous)
                .stroke(cores.linha, lineWidth: 1)
        )
    }
}

/// Linha de equipamento: nome, faixa, leitura em mono e a barra de temperatura.
///
/// Nome e faixa à esquerda, leitura em coluna própria à direita, bolinha e fundo
/// tonal no lugar do selo — a gramática da linha de pendência. Embaixo, a barra
/// de temperatura na cor do estado: é a outra lista que a cozinha varre de luva,
/// comparando número com número na vertical.
///
/// Sem faixa colorida à esquerda: o design system a reserva ao aviso de
/// reprovação por item crítico.
struct LinhaDeEquipamento: View {
    @Environment(\.cores) private var cores

    let nome: String
    let faixa: String
    let leitura: String
    let tom: TomDeSelo
    /// Estado da barra; nulo esconde a barra.
    var barra: BarraDeTemperatura.Estado?
    /// De 0 a 1: onde a leitura cai na escala do equipamento.
    var preenchimento: Double = 0

    var body: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            LinhaAdaptavel {
                HStack(spacing: Medidas.espaco) {
                    Circle()
                        .fill(marcador)
                        .frame(width: 10, height: 10)
                        .accessibilityHidden(true)

                    VStack(alignment: .leading, spacing: 2) {
                        Text(nome)
                            .font(Tipografia.cabecalhoDeLinha)
                            .foregroundStyle(cores.tinta)
                            .lineLimit(3)
                        Text(faixa)
                            .font(Tipografia.monoMiudo)
                            .foregroundStyle(tom == .critico ? cores.critico : cores.tinta3)
                            .lineLimit(2)
                    }
                }
            } acessorio: {
                Text(leitura)
                    .font(Tipografia.monoForte)
                    .foregroundStyle(frente)
                    .lineLimit(1)
                    .fixedSize()
            }

            if let barra {
                BarraDeTemperatura(estado: barra, preenchimento: preenchimento)
            }
        }
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 12)
        .frame(minHeight: 64)
        .background(fundo, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var marcador: Color {
        switch tom {
        case .critico: cores.critico
        case .atencao: cores.ambarForte
        case .info: cores.info
        case .ok: cores.ok
        case .neutro: cores.tinta4
        }
    }

    private var frente: Color {
        switch tom {
        case .critico: cores.critico
        case .atencao: cores.atencao
        case .info: cores.info
        case .ok: cores.tinta
        case .neutro: cores.tinta3
        }
    }

    private var fundo: Color {
        tom == .critico ? cores.criticoFundo : cores.papel2
    }
}
