import SwiftUI
import SaniflowKit

/*
 Vistas das Live Activities: tela de bloqueio e Dynamic Island.

 Moram num arquivo próprio, compilado em dois alvos: na extensão de widget, que
 as entrega ao sistema, e no alvo de testes do aplicativo, que as desenha com
 `ImageRenderer` para as capturas do site (`CapturasDoAoVivoTests`). Por isso
 recebem atributos e estado soltos, e não o `ActivityViewContext`, que só o
 sistema sabe criar. A configuração (`ActivityConfiguration`, regiões da ilha,
 fundo, `widgetURL`) fica em `SaniflowWidgets.swift`.

 O desenho segue o design system (design-system/README.md): a atividade é o
 cartão escuro da tela, em `noite` liso; título em Bricolage Grotesque, texto em
 Figtree e só os dados (temperatura, contagem, lote) em JetBrains Mono; a cor
 diz o estágio e o estágio também vem escrito no selo. A ação é o botão
 `acento` com brilho. Sem degradê, sem faixa colorida, sem emoji.
 */

// MARK: - Paleta

/// As cores da atividade, todas do design system.
///
/// A extensão não importa o tema do aplicativo, então os valores se repetem
/// aqui — sempre um token de `design-system/tokens.json` ou o par escuro dele em
/// `Tema.swift` (`CoresSaniflow.escuras`), porque a atividade é um cartão escuro
/// e a Dynamic Island é preta nos dois temas do aparelho.
enum AoVivoPaleta {
    /// `noite` — fundo do cartão escuro.
    static let noite = Color(red: 0x0B / 255, green: 0x13 / 255, blue: 0x24 / 255)
    /// `noiteTexto` — texto de apoio sobre `noite`.
    static let noiteTexto = Color(red: 0xB9 / 255, green: 0xBC / 255, blue: 0xC6 / 255)
    /// `acento` — o botão da ação, cheio, com texto branco.
    static let acento = Color(red: 0x1D / 255, green: 0x4E / 255, blue: 0xD8 / 255)
    /// `acento` do tema escuro — a barra no prazo, legível sobre `noite`.
    static let acentoNoEscuro = Color(red: 0x7F / 255, green: 0xA2 / 255, blue: 0xFF / 255)
    /// `menta` — concluído, sobre fundo `noite`.
    static let menta = Color(red: 0x7F / 255, green: 0xE0 / 255, blue: 0xA8 / 255)
    /// `ambar` do tema escuro — perto do limite.
    static let ambar = Color(red: 0xE9 / 255, green: 0xB0 / 255, blue: 0x4A / 255)
    /// `coral` do tema escuro — fora do prazo.
    static let coral = Color(red: 0xFF / 255, green: 0x8A / 255, blue: 0x73 / 255)

    static func cor(_ estagio: PainelDeResfriamento.Estagio) -> Color {
        switch estagio {
        case .noPrazo: acentoNoEscuro
        case .pertoDoLimite: ambar
        case .foraDoPrazo, .concluidoForaDoPrazo: coral
        case .concluidoNoPrazo: menta
        }
    }

    static func icone(_ estagio: PainelDeResfriamento.Estagio) -> String {
        switch estagio {
        case .noPrazo, .pertoDoLimite: "thermometer.medium"
        case .foraDoPrazo: "exclamationmark.triangle.fill"
        case .concluidoNoPrazo, .concluidoForaDoPrazo: "checkmark"
        }
    }
}

// MARK: - Letra

/// As três famílias do produto, registradas na extensão (`UIAppFonts` do
/// `project.yml`). Os nomes são os PostScript de `ios/Fontes`, conferidos por
/// `ferramentas/conferir-design.py`.
enum AoVivoLetra {
    static func titulo(_ tamanho: CGFloat) -> Font {
        .custom("BricolageGrotesque-Bold", size: tamanho, relativeTo: .headline)
    }

    static func texto(_ tamanho: CGFloat) -> Font {
        .custom("Figtree-Regular", size: tamanho, relativeTo: .footnote)
    }

    static func rotulo(_ tamanho: CGFloat) -> Font {
        .custom("Figtree-SemiBold", size: tamanho, relativeTo: .footnote)
    }

    static func dado(_ tamanho: CGFloat) -> Font {
        .custom("JetBrainsMono-SemiBold", size: tamanho, relativeTo: .title3)
    }

    static func contagem(_ tamanho: CGFloat) -> Font {
        .custom("JetBrainsMono-Medium", size: tamanho, relativeTo: .footnote)
    }

    /// `21 °C` com o número na fonte de dados e a unidade em Figtree: na
    /// monoespaçada o espaço e o grau ocupam uma coluna cada e a unidade
    /// ficava solta do número ("21  °C").
    static func temperatura(_ valor: String, numero: Font, unidade: Font) -> Text {
        guard let corte = valor.range(of: " °") else { return Text(valor).font(numero) }
        let digitos = String(valor[valor.startIndex..<corte.lowerBound])
        let sufixo = String(valor[corte.upperBound...])
        return Text(digitos).font(numero) + Text("\u{2009}°" + sufixo).font(unidade)
    }
}

// MARK: - Peças

/// O símbolo da marca, o "b" com a folha, em branco para o fundo escuro.
struct AoVivoMarca: View {
    var lado: CGFloat = 18

    var body: some View {
        Image("MarcaAoVivo")
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .frame(width: lado, height: lado)
            .accessibilityHidden(true)
    }
}

/// Selo do estágio: pílula com o texto na cor do estado; fora do prazo vem cheio.
struct AoVivoSelo: View {
    let estagio: PainelDeResfriamento.Estagio

    var body: some View {
        let cor = AoVivoPaleta.cor(estagio)
        let cheio = estagio == .foraDoPrazo
        Text(estagio.rotulo)
            .font(AoVivoLetra.rotulo(12))
            .lineLimit(1)
            .padding(.horizontal, 9)
            .padding(.vertical, 3)
            .foregroundStyle(cheio ? AoVivoPaleta.noite : cor)
            .background(Capsule().fill(cheio ? cor : cor.opacity(0.16)))
    }
}

/// A queda de temperatura até o alvo. Trilho claro, preenchimento na cor do
/// estágio; os cantos de 3 pt são os das barras de dado do design system.
struct AoVivoBarra: View {
    let progresso: Double
    let cor: Color

    var body: some View {
        let fracao = CGFloat(min(max(progresso, 0), 1))
        GeometryReader { espaco in
            ZStack(alignment: .leading) {
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(Color.white.opacity(0.14))
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(cor)
                    .frame(width: max(6, espaco.size.width * fracao))
            }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
}

/// O botão da ação: `acento` cheio, texto branco e o brilho da landing.
struct AoVivoBotao: View {
    let texto: String
    var compacto = false

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "thermometer.medium")
                .font(.system(size: compacto ? 11 : 12, weight: .semibold))
            Text(texto)
                .font(AoVivoLetra.rotulo(compacto ? 12 : 13))
                .lineLimit(1)
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, compacto ? 10 : 12)
        .padding(.vertical, compacto ? 6 : 8)
        .background(Capsule().fill(AoVivoPaleta.acento))
        .shadow(color: AoVivoPaleta.acento.opacity(0.6), radius: 8, x: 0, y: 4)
    }
}

/// A contagem até o prazo (ou o atraso depois dele).
///
/// Ao vivo, é o relógio do sistema: anda sozinho, sem o aplicativo publicar uma
/// atualização por minuto. Nas capturas (`aoVivo == false`) sai o mesmo número,
/// parado no instante `agora` da cena, para a imagem não depender da hora em
/// que o teste rodou.
struct AoVivoContagem: View {
    let limite: Date
    let agora: Date
    /// `true` conta o atraso depois do prazo; `false` conta o que falta.
    var atraso = false
    var aoVivo = true

    var body: some View {
        Group {
            if !aoVivo {
                Text(Self.fixo(atraso ? agora.timeIntervalSince(limite) : limite.timeIntervalSince(agora)))
            } else if atraso {
                // `.timer` conta para cima depois da data: o atraso cresce sozinho.
                Text(limite, style: .timer)
            } else {
                Text(timerInterval: min(agora, limite)...limite, countsDown: true)
            }
        }
        .monospacedDigit()
        .lineLimit(1)
    }

    /// `47:00`, `1:12:05` — o formato do relógio do sistema.
    static func fixo(_ intervalo: TimeInterval) -> String {
        let total = max(0, Int(intervalo.rounded()))
        let horas = total / 3600
        let minutos = (total % 3600) / 60
        let segundos = total % 60
        if horas > 0 { return String(format: "%d:%02d:%02d", horas, minutos, segundos) }
        return String(format: "%d:%02d", minutos, segundos)
    }
}

// MARK: - Resfriamento: tela de bloqueio

/// O resfriamento na tela de bloqueio (e no banner das versões sem ilha).
///
/// Quatro linhas, na ordem em que a pessoa pergunta: em que pé está (selo), o
/// quê (produto, lote e a temperatura grande), quanto já esfriou (barra) e até
/// quando, com o botão para registrar a medição. Cabe nos 160 pt que o sistema
/// concede à atividade (`CapturasDoAoVivoTests` confere a altura).
struct AoVivoResfriamentoBloqueio: View {
    let atributos: AtributosDeResfriamento
    let estado: AtributosDeResfriamento.ContentState
    var agora: Date = .now
    var aoVivo = true
    var registrar: URL?

    @Environment(\.isLuminanceReduced) private var luminanciaReduzida

    var body: some View {
        let painel = estado.painel(alvo: atributos.temperaturaAlvo, agora: agora)
        let cor = AoVivoPaleta.cor(painel.estagio)

        VStack(alignment: .leading, spacing: 7) {
            VStack(alignment: .leading, spacing: 7) {
                HStack(spacing: 6) {
                    AoVivoMarca(lado: 18)
                    Text("Resfriamento · \(atributos.nomeDaUnidade)")
                        .font(AoVivoLetra.rotulo(13))
                        .foregroundStyle(AoVivoPaleta.noiteTexto)
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    AoVivoSelo(estagio: painel.estagio)
                }

                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(atributos.nomeDoProduto)
                            .font(AoVivoLetra.titulo(20))
                            .tracking(-0.6)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text(subtitulo(painel))
                            .font(AoVivoLetra.texto(13))
                            .foregroundStyle(AoVivoPaleta.noiteTexto)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    AoVivoLetra.temperatura(painel.temperatura, numero: AoVivoLetra.dado(28), unidade: AoVivoLetra.rotulo(22))
                        .foregroundStyle(painel.estagio == .foraDoPrazo ? cor : Color.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }

                AoVivoBarra(progresso: painel.progresso, cor: luminanciaReduzida ? cor.opacity(0.7) : cor)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(painel.rotuloDeAcessibilidade(produto: atributos.nomeDoProduto, lote: atributos.codigoDoLote))

            HStack(alignment: .center, spacing: 8) {
                AoVivoResfriamentoPrazo(painel: painel, limite: estado.limite, agora: agora, aoVivo: aoVivo)
                Spacer(minLength: 8)
                if let acao = painel.acao, let registrar {
                    Link(destination: registrar) {
                        AoVivoBotao(texto: acao)
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .foregroundStyle(Color.white)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    private func subtitulo(_ painel: PainelDeResfriamento) -> String {
        [atributos.codigoDoLote, "alvo \(painel.alvo)"]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
            .joined(separator: " · ")
    }
}

/// A linha do prazo: a frase e, embaixo, a contagem (ou o atraso).
struct AoVivoResfriamentoPrazo: View {
    let painel: PainelDeResfriamento
    let limite: Date
    let agora: Date
    var aoVivo = true

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(painel.frase)
                .font(AoVivoLetra.texto(13))
                .foregroundStyle(AoVivoPaleta.noiteTexto)
                .lineLimit(1)
                .minimumScaleFactor(0.85)
            if painel.mostraContagem {
                HStack(spacing: 4) {
                    AoVivoContagem(limite: limite, agora: agora, aoVivo: aoVivo)
                        .font(AoVivoLetra.contagem(15))
                        .foregroundStyle(Color.white)
                    Text("restantes")
                        .font(AoVivoLetra.texto(13))
                        .foregroundStyle(AoVivoPaleta.noiteTexto)
                        .lineLimit(1)
                }
            } else if painel.estagio == .foraDoPrazo {
                HStack(spacing: 4) {
                    Text("Atraso")
                        .font(AoVivoLetra.texto(13))
                        .foregroundStyle(AoVivoPaleta.noiteTexto)
                        .lineLimit(1)
                    AoVivoContagem(limite: limite, agora: agora, atraso: true, aoVivo: aoVivo)
                        .font(AoVivoLetra.contagem(15))
                        .foregroundStyle(AoVivoPaleta.coral)
                }
            }
        }
    }
}

// MARK: - Resfriamento: Dynamic Island

/// Região esquerda da ilha expandida: marca, produto e lote.
struct AoVivoResfriamentoIlhaEsquerda: View {
    let atributos: AtributosDeResfriamento

    var body: some View {
        HStack(spacing: 8) {
            AoVivoMarca(lado: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(atributos.nomeDoProduto)
                    .font(AoVivoLetra.titulo(16))
                    .tracking(-0.4)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text(atributos.codigoDoLote ?? atributos.nomeDaUnidade)
                    .font(AoVivoLetra.contagem(12))
                    .foregroundStyle(AoVivoPaleta.noiteTexto)
                    .lineLimit(1)
            }
        }
        .foregroundStyle(Color.white)
        .padding(.leading, 4)
    }
}

/// Região direita da ilha expandida: a temperatura e o alvo.
struct AoVivoResfriamentoIlhaDireita: View {
    let atributos: AtributosDeResfriamento
    let estado: AtributosDeResfriamento.ContentState
    var agora: Date = .now

    var body: some View {
        let painel = estado.painel(alvo: atributos.temperaturaAlvo, agora: agora)
        VStack(alignment: .trailing, spacing: 1) {
            AoVivoLetra.temperatura(painel.temperatura, numero: AoVivoLetra.dado(24), unidade: AoVivoLetra.rotulo(19))
                .foregroundStyle(painel.estagio == .foraDoPrazo ? AoVivoPaleta.coral : Color.white)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text("alvo \(painel.alvo)")
                .font(AoVivoLetra.texto(12))
                .foregroundStyle(AoVivoPaleta.noiteTexto)
                .lineLimit(1)
        }
        .padding(.trailing, 4)
    }
}

/// Região de baixo da ilha expandida: barra, selo, prazo e o botão.
struct AoVivoResfriamentoIlhaBase: View {
    let atributos: AtributosDeResfriamento
    let estado: AtributosDeResfriamento.ContentState
    var agora: Date = .now
    var aoVivo = true
    var registrar: URL?

    var body: some View {
        let painel = estado.painel(alvo: atributos.temperaturaAlvo, agora: agora)
        VStack(alignment: .leading, spacing: 10) {
            AoVivoBarra(progresso: painel.progresso, cor: AoVivoPaleta.cor(painel.estagio))
            HStack(alignment: .center, spacing: 8) {
                AoVivoResfriamentoPrazo(painel: painel, limite: estado.limite, agora: agora, aoVivo: aoVivo)
                Spacer(minLength: 6)
                if let acao = painel.acao, let registrar {
                    Link(destination: registrar) {
                        AoVivoBotao(texto: acao, compacto: true)
                    }
                } else {
                    AoVivoSelo(estagio: painel.estagio)
                }
            }
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 4)
        .padding(.top, 4)
        .accessibilityElement(children: .contain)
    }
}

/// Ilha compacta, à esquerda: a marca, que diz de quem é a atividade.
struct AoVivoResfriamentoCompactoEsquerda: View {
    var body: some View {
        AoVivoMarca(lado: 20)
            .padding(.leading, 2)
    }
}

/// Ilha compacta, à direita: o que se decide sem abrir — o tempo que falta, o
/// atraso, ou a temperatura final.
struct AoVivoResfriamentoCompactoDireita: View {
    let atributos: AtributosDeResfriamento
    let estado: AtributosDeResfriamento.ContentState
    var agora: Date = .now
    var aoVivo = true

    var body: some View {
        let painel = estado.painel(alvo: atributos.temperaturaAlvo, agora: agora)
        let cor = AoVivoPaleta.cor(painel.estagio)
        Group {
            if painel.estagio.emAndamento {
                AoVivoContagem(
                    limite: estado.limite, agora: agora,
                    atraso: painel.estagio == .foraDoPrazo, aoVivo: aoVivo
                )
                .font(AoVivoLetra.contagem(14))
                .foregroundStyle(painel.estagio == .noPrazo ? Color.white : cor)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 56)
            } else {
                AoVivoLetra.temperatura(painel.temperatura, numero: AoVivoLetra.contagem(14), unidade: AoVivoLetra.rotulo(12))
                    .foregroundStyle(cor)
                    .lineLimit(1)
            }
        }
        .padding(.trailing, 2)
        .accessibilityLabel("\(atributos.nomeDoProduto), \(painel.estagio.rotulo)")
    }
}

/// Ilha mínima (quando há outra atividade): um anel com a queda de
/// temperatura, na cor do estágio, em volta do ícone do estágio.
struct AoVivoResfriamentoMinimo: View {
    let atributos: AtributosDeResfriamento
    let estado: AtributosDeResfriamento.ContentState
    var agora: Date = .now

    var body: some View {
        let painel = estado.painel(alvo: atributos.temperaturaAlvo, agora: agora)
        let cor = AoVivoPaleta.cor(painel.estagio)
        ZStack {
            Circle()
                .stroke(Color.white.opacity(0.2), lineWidth: 2.5)
            Circle()
                .trim(from: 0, to: CGFloat(painel.progresso))
                .stroke(cor, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Image(systemName: AoVivoPaleta.icone(painel.estagio))
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(cor)
        }
        .frame(width: 22, height: 22)
        .accessibilityLabel("Resfriamento de \(atributos.nomeDoProduto), \(painel.estagio.rotulo)")
    }
}

// MARK: - Visita

/// A visita técnica na tela de bloqueio: unidade, roteiro, itens e, ao fim, a
/// nota e o envio do relatório.
struct AoVivoVisitaBloqueio: View {
    let atributos: AtributosDeVisita
    let estado: AtributosDeVisita.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                AoVivoMarca(lado: 18)
                Text("Visita técnica · \(atributos.nomeDoRoteiro)")
                    .font(AoVivoLetra.rotulo(13))
                    .foregroundStyle(AoVivoPaleta.noiteTexto)
                    .lineLimit(1)
                Spacer(minLength: 8)
                AoVivoVisitaSelo(estado: estado)
            }
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(atributos.nomeDaUnidade)
                    .font(AoVivoLetra.titulo(20))
                    .tracking(-0.6)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Spacer(minLength: 8)
                if let score = estado.score {
                    Text("\(score)%")
                        .font(AoVivoLetra.dado(28))
                        .foregroundStyle(score >= 85 ? AoVivoPaleta.menta : AoVivoPaleta.ambar)
                        .lineLimit(1)
                }
            }
            AoVivoBarra(
                progresso: estado.progresso,
                cor: estado.relatorioEnviado ? AoVivoPaleta.menta : AoVivoPaleta.acentoNoEscuro
            )
            Text(AoVivoVisitaSelo.itens(estado))
                .font(AoVivoLetra.contagem(13))
                .foregroundStyle(AoVivoPaleta.noiteTexto)
                .lineLimit(1)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .foregroundStyle(Color.white)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityElement(children: .combine)
    }
}

struct AoVivoVisitaSelo: View {
    let estado: AtributosDeVisita.ContentState

    var body: some View {
        let cor = estado.relatorioEnviado ? AoVivoPaleta.menta : AoVivoPaleta.acentoNoEscuro
        Text(estado.relatorioEnviado ? "Relatório enviado" : "Em andamento")
            .font(AoVivoLetra.rotulo(12))
            .lineLimit(1)
            .padding(.horizontal, 9)
            .padding(.vertical, 3)
            .foregroundStyle(cor)
            .background(Capsule().fill(cor.opacity(0.16)))
    }

    /// `12 de 40 itens · 30%`
    static func itens(_ estado: AtributosDeVisita.ContentState) -> String {
        let percentual = Int((estado.progresso * 100).rounded())
        return "\(estado.itensRespondidos) de \(estado.totalDeItens) itens · \(percentual)%"
    }
}
