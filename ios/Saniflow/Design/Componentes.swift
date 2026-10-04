import SwiftUI

/// Peças reaproveitadas nas doze telas.
///
/// O aplicativo inteiro é feito de superfície branca separada por régua de um
/// ponto — sem sombra, sem cartão flutuante. Concentrar isso aqui é o que impede
/// que cada tela invente a própria borda e o produto vire uma colcha.

/// Régua de um ponto — o único separador do produto.
struct Regua: View {
    @Environment(\.cores) private var cores
    var forte = false

    var body: some View {
        Rectangle()
            .fill(forte ? cores.linha : cores.linha2)
            .frame(height: 1)
            .frame(maxWidth: .infinity)
    }
}

/// Rótulo monoespaçado em caixa alta, como o `01 O PROBLEMA` do site.
struct RotuloMono: View {
    @Environment(\.cores) private var cores
    let texto: String
    var cor: Color?

    init(_ texto: String, cor: Color? = nil) {
        self.texto = texto
        self.cor = cor
    }

    var body: some View {
        Text(texto.uppercased())
            .font(Tipografia.rotuloMono)
            .tracking(1.5)
            .foregroundStyle(cor ?? cores.tinta3)
    }
}

enum TomDeSelo { case neutro, ok, atencao, critico, info }

/// Selo compacto de estado: `ok`, `desvio`, `−1d`, `92%`.
struct Selo: View {
    @Environment(\.cores) private var cores
    let texto: String
    var tom: TomDeSelo = .neutro

    private var frente: Color {
        switch tom {
        case .neutro: cores.tinta2
        case .ok: cores.ok
        case .atencao: cores.atencao
        case .critico: cores.critico
        case .info: cores.info
        }
    }

    private var fundo: Color {
        switch tom {
        case .neutro: cores.papel3
        case .ok: cores.okFundo
        case .atencao: cores.atencaoFundo
        case .critico: cores.criticoFundo
        case .info: cores.infoFundo
        }
    }

    var body: some View {
        Text(texto)
            .font(Tipografia.monoMiudo)
            .foregroundStyle(frente)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(fundo, in: RoundedRectangle(cornerRadius: Medidas.raio1))
    }
}

/// Número grande com rótulo — os quatro cartões da tela inicial.
struct CartaoDeMetrica: View {
    @Environment(\.cores) private var cores
    let rotulo: String
    let valor: String
    var corDoValor: Color?
    var aoTocar: (() -> Void)?

    var body: some View {
        let conteudo = VStack(alignment: .leading, spacing: 2) {
            Text(rotulo)
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta3)
                .lineLimit(1)
            Text(valor)
                .font(Tipografia.titulo)
                .foregroundStyle(corDoValor ?? cores.tinta)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio2).stroke(cores.linha, lineWidth: 1)
        )
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(rotulo): \(valor)")

        if let aoTocar {
            Button(action: aoTocar) { conteudo }.buttonStyle(.plain)
        } else {
            conteudo
        }
    }
}

/// Botão principal — largura cheia, altura de alvo grande.
struct BotaoPrimario: View {
    @Environment(\.cores) private var cores
    let texto: String
    var habilitado = true
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            Text(texto)
                .font(Tipografia.botao)
                .foregroundStyle(habilitado ? Color.white : cores.tinta4)
                .frame(maxWidth: .infinity)
                .frame(height: Medidas.alvoDeToque)
                .background(
                    habilitado ? cores.acento : cores.papel3,
                    in: RoundedRectangle(cornerRadius: Medidas.raio2)
                )
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
    }
}

/// Botão secundário — contorno fino, sem preenchimento.
struct BotaoSecundario: View {
    @Environment(\.cores) private var cores
    let texto: String
    var habilitado = true
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            Text(texto)
                .font(Tipografia.botao)
                .foregroundStyle(habilitado ? cores.tinta : cores.tinta4)
                .frame(maxWidth: .infinity)
                .frame(height: Medidas.alvoDeToque)
                .overlay(
                    RoundedRectangle(cornerRadius: Medidas.raio2).stroke(cores.linha, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
    }
}

/// Linha de lista com título, detalhe e um selo à direita.
struct LinhaDeLista<Acessorio: View>: View {
    @Environment(\.cores) private var cores
    let titulo: String
    var detalhe: String?
    var marcador: Color?
    @ViewBuilder var acessorio: () -> Acessorio

    var body: some View {
        HStack(spacing: Medidas.espaco) {
            if let marcador {
                // `.d` do site é um círculo de 6px, não um quadrado arredondado.
                Circle()
                    .fill(marcador)
                    .frame(width: 8, height: 8)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                    .lineLimit(2)
                if let detalhe {
                    Text(detalhe)
                        .font(Tipografia.miudo)
                        .foregroundStyle(cores.tinta3)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: Medidas.espacoCurto)
            acessorio()
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, 12)
        .frame(minHeight: Medidas.alvoDeToque)
        .contentShape(Rectangle())
    }
}

extension LinhaDeLista where Acessorio == EmptyView {
    init(titulo: String, detalhe: String? = nil, marcador: Color? = nil) {
        self.init(titulo: titulo, detalhe: detalhe, marcador: marcador) { EmptyView() }
    }
}

/// Par rótulo/valor empilhado, o formato de leitura de campo do produto.
struct CampoDeLeitura: View {
    @Environment(\.cores) private var cores
    let rotulo: String
    let valor: String
    var mono = false
    var corDoValor: Color?

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(rotulo)
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta3)
            Text(valor)
                .font(mono ? Tipografia.mono : Tipografia.cabecalhoDeLinha)
                .foregroundStyle(corDoValor ?? cores.tinta)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 10)
    }
}

/// Barra de progresso fina, usada na fila de impressão e no resfriamento.
struct BarraDeProgresso: View {
    @Environment(\.cores) private var cores
    let progresso: Double
    var cor: Color?

    var body: some View {
        GeometryReader { medida in
            ZStack(alignment: .leading) {
                Rectangle().fill(cores.papel3)
                Rectangle()
                    .fill(cor ?? cores.acento)
                    .frame(width: medida.size.width * min(max(progresso, 0), 1))
            }
        }
        .frame(height: 4)
        .clipShape(RoundedRectangle(cornerRadius: 2))
        .accessibilityHidden(true)
    }
}

/// Aviso de estado vazio, sempre com o que fazer a seguir.
struct EstadoVazio<Acao: View>: View {
    @Environment(\.cores) private var cores
    let titulo: String
    let detalhe: String
    @ViewBuilder var acao: () -> Acao

    var body: some View {
        VStack(spacing: Medidas.espacoCurto) {
            Text(titulo).font(Tipografia.secao).foregroundStyle(cores.tinta)
            Text(detalhe)
                .font(Tipografia.corpoMenor)
                .foregroundStyle(cores.tinta3)
                .multilineTextAlignment(.center)
            acao()
        }
        .frame(maxWidth: .infinity)
        .padding(Medidas.margem)
    }
}

extension EstadoVazio where Acao == EmptyView {
    init(titulo: String, detalhe: String) {
        self.init(titulo: titulo, detalhe: detalhe) { EmptyView() }
    }
}

/// Faixa fixa no topo quando há trabalho represado esperando sinal.
struct FaixaDeSincronizacao: View {
    @Environment(\.cores) private var cores
    let texto: String

    var body: some View {
        HStack(spacing: Medidas.espacoCurto) {
            Circle().fill(cores.atencao).frame(width: 6, height: 6)
            Text(texto).font(Tipografia.miudo).foregroundStyle(cores.atencao)
            Spacer()
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, 8)
        .background(cores.atencaoFundo)
    }
}

/// Campo de texto sem Material — mantém a régua fina do resto do produto.
struct CampoDeTextoSimples: View {
    @Environment(\.cores) private var cores
    @Binding var valor: String
    let dica: String
    var linhas: Int = 1
    var numerico = false

    var body: some View {
        Group {
            if linhas > 1 {
                TextField(dica, text: $valor, axis: .vertical)
                    .lineLimit(linhas...linhas)
            } else {
                TextField(dica, text: $valor)
                    .keyboardType(numerico ? .numbersAndPunctuation : .default)
            }
        }
        .font(numerico ? Tipografia.mono : Tipografia.corpo)
        .foregroundStyle(cores.tinta)
        .padding(12)
        .frame(minHeight: linhas > 1 ? nil : Medidas.alvoDeToque)
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio2).stroke(cores.linha, lineWidth: 1)
        )
    }
}

/// Botão de escolha em faixa — conservação, quantidade, gravidade.
struct BotaoDeEscolha: View {
    @Environment(\.cores) private var cores
    let texto: String
    let escolhido: Bool
    var habilitado = true
    var cor: Color?
    var fundo: Color?
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            Text(texto)
                .font(Tipografia.mono)
                .foregroundStyle(
                    habilitado ? (escolhido ? (cor ?? cores.acento) : cores.tinta) : cores.tinta4
                )
                .frame(maxWidth: .infinity)
                .frame(height: Medidas.alvoDeToque)
                .background(
                    escolhido ? (fundo ?? cores.acentoFundo) : cores.papel,
                    in: RoundedRectangle(cornerRadius: Medidas.raio2)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: Medidas.raio2)
                        .stroke(escolhido ? (cor ?? cores.acento) : cores.linha, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
    }
}

/// Cabeçalho de tela, com título à esquerda e um indicador opcional à direita.
struct CabecalhoDeTela<Acessorio: View>: View {
    @Environment(\.cores) private var cores
    let titulo: String
    var subtitulo: String?
    @ViewBuilder var acessorio: () -> Acessorio

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .center, spacing: Medidas.espaco) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(titulo)
                        .font(Tipografia.secao)
                        .foregroundStyle(cores.tinta)
                        .lineLimit(1)
                    if let subtitulo {
                        Text(subtitulo)
                            .font(Tipografia.miudo)
                            .foregroundStyle(cores.tinta3)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                acessorio()
            }
            .padding(.horizontal, Medidas.margem)
            .frame(minHeight: Medidas.alvoDeToque)
            Regua()
        }
        .background(cores.papel)
    }
}

extension CabecalhoDeTela where Acessorio == EmptyView {
    init(titulo: String, subtitulo: String? = nil) {
        self.init(titulo: titulo, subtitulo: subtitulo) { EmptyView() }
    }
}

/// Campo de formulário: rótulo em cima, erro embaixo.
///
/// O erro fica colado no campo, e não numa faixa no topo da tela. Erro agrupado
/// obriga a pessoa a procurar qual dos cinco campos ele descreve — e quem está
/// preenchendo isso está com pressa.
///
/// A borda muda de cor quando há erro, mas a cor não é o único sinal: o texto do
/// erro aparece de qualquer forma. Cor sozinha não é acessível.
struct CampoDeFormulario: View {
    @Environment(\.cores) private var cores
    @FocusState private var focado: Bool
    let rotulo: String
    @Binding var valor: String
    var dica: String = ""
    var erro: String?
    var apoio: String?
    var segredo = false
    var teclado: UIKeyboardType = .default
    var capitalizacao: TextInputAutocapitalization = .sentences
    var habilitado = true
    var identificador = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(rotulo)
                .font(Tipografia.miudo)
                .foregroundStyle(erro == nil ? cores.tinta3 : cores.critico)

            Group {
                if segredo {
                    SecureField(dica, text: $valor)
                } else {
                    TextField(dica, text: $valor)
                }
            }
            .font(Tipografia.corpo)
            .foregroundStyle(cores.tinta)
            .keyboardType(teclado)
            .textInputAutocapitalization(capitalizacao)
            .autocorrectionDisabled(teclado == .emailAddress || segredo)
            .focused($focado)
            .submitLabel(.done)
            .onSubmit { focado = false }
            .disabled(!habilitado)
            .accessibilityIdentifier(identificador.isEmpty ? rotulo : identificador)
            .padding(12)
            .frame(minHeight: Medidas.alvoDeToque)
            .background(habilitado ? cores.papel : cores.papel3)
            .overlay(
                RoundedRectangle(cornerRadius: Medidas.raio2)
                    .stroke(erro == nil ? cores.linha : cores.critico, lineWidth: 1)
            )

            if let abaixo = erro ?? apoio {
                Text(abaixo)
                    .font(Tipografia.miudo)
                    .foregroundStyle(erro == nil ? cores.tinta3 : cores.critico)
            }
        }
    }
}

/// Escolha entre poucas opções, todas visíveis.
///
/// Botões lado a lado e não `Picker`: quando as opções são duas ou três e a
/// escolha muda o que a tela mostra — dias ou horas, tabela vertical ou
/// horizontal, ficha ou folha — esconder as alternativas atrás de um toque faz
/// quem usa esquecer que elas existem.
///
/// Acima de quatro opções o rótulo começa a ser cortado no aparelho estreito;
/// nesse caso a lista suspensa é o componente certo, e este não deve ser usado.
struct SeletorDeOpcoes<Opcao: Hashable>: View {
    @Environment(\.cores) private var cores
    let opcoes: [Opcao]
    let escolhida: Opcao
    let rotulo: (Opcao) -> String
    var habilitada: (Opcao) -> Bool = { _ in true }
    let aoEscolher: (Opcao) -> Void

    var body: some View {
        // `.sc-seg` do site: trilho em `--p3`, 2pt de folga, e o escolhido em
        // papel branco com sombra — não em acento sólido. A diferença importa: o
        // acento sólido pesa como botão de ação, e isto é escolha de leitura.
        HStack(spacing: 2) {
            ForEach(opcoes, id: \.self) { opcao in
                let ativa = opcao == escolhida
                let podeEscolher = habilitada(opcao)
                Button { aoEscolher(opcao) } label: {
                    Text(rotulo(opcao))
                        .font(Tipografia.botao)
                        // Indisponível continua visível: sumir com a opção
                        // esconde que ela existe, e a pessoa fica procurando.
                        .foregroundStyle(
                            !podeEscolher ? cores.tinta4 : (ativa ? cores.tinta : cores.tinta3)
                        )
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                        .padding(.horizontal, 6)
                        .frame(maxWidth: .infinity)
                        .frame(height: Medidas.alvoDeToque - 4)
                        .background(
                            ativa ? cores.papel : Color.clear,
                            in: RoundedRectangle(cornerRadius: Medidas.raio1)
                        )
                        .shadow(
                            color: ativa ? Color.black.opacity(0.05) : .clear,
                            radius: 1, y: 1
                        )
                }
                .buttonStyle(.plain)
                .disabled(!podeEscolher)
                .accessibilityAddTraits(ativa ? [.isSelected, .isButton] : .isButton)
            }
        }
        .padding(2)
        .background(cores.papel3)
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio2))
    }
}

/// Linha de validade — a `.sc-vl` do site.
///
/// Barra lateral colorida e fundo tonal, com o prazo em mono à direita. A cor
/// aparece três vezes na mesma linha — barra, fundo e prazo — porque esta é a
/// lista que a cozinha varre com o canto do olho, de luva, com pressa. Um ponto
/// de 6px não sobrevive a essa leitura.
struct LinhaDeValidade: View {
    @Environment(\.cores) private var cores
    let titulo: String
    let detalhe: String
    let prazo: String
    let tom: TomDeSelo

    var body: some View {
        HStack(spacing: 0) {
            Rectangle()
                .fill(frente)
                .frame(width: 3)

            VStack(alignment: .leading, spacing: 1) {
                Text(titulo)
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                    .lineLimit(2)
                Text(detalhe)
                    .font(Tipografia.monoMiudo)
                    .foregroundStyle(cores.tinta3)
                    .lineLimit(1)
            }
            .padding(.horizontal, Medidas.espaco)
            .padding(.vertical, 8)

            Spacer(minLength: 0)

            Text(prazo)
                .font(Tipografia.mono)
                .foregroundStyle(tom == .neutro ? cores.tinta3 : frente)
                .lineLimit(1)
                .padding(.trailing, Medidas.espaco)
        }
        .frame(minHeight: Medidas.alvoDeToque)
        .background(fundo)
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio1))
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, 3)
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
        case .ok, .neutro: Color.clear
        }
    }
}

/// Par rótulo/valor em uma linha — a `.sc-kv` do site.
///
/// Rótulo à esquerda em cinza, valor à direita em mono, com fio embaixo. É o
/// formato de conferência: quem lê está comparando o valor com o que vê na
/// bancada, e a coluna alinhada à direita torna a varredura vertical possível.
///
/// Diferente de `CampoDeLeitura`, que empilha — aquele é para formulário, este é
/// para leitura.
struct LinhaDeValor: View {
    @Environment(\.cores) private var cores
    let rotulo: String
    let valor: String
    var corDoValor: Color?

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: Medidas.espaco) {
                Text(rotulo)
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta3)
                    .lineLimit(1)
                Spacer(minLength: 0)
                Text(valor)
                    .font(Tipografia.mono)
                    .foregroundStyle(corDoValor ?? cores.tinta)
                    .lineLimit(1)
                    .multilineTextAlignment(.trailing)
            }
            .padding(.vertical, 7)
            Regua()
        }
    }
}

/// Aviso curto com marcador — a `.sc-note` do site.
///
/// Fundo `--p2` e raio pequeno. Serve para estado de aparelho: impressora
/// conectada, ação corretiva exigida. Não é erro nem sucesso — é situação.
struct Nota: View {
    @Environment(\.cores) private var cores
    let texto: String
    var tom: TomDeSelo = .neutro

    var body: some View {
        HStack(spacing: Medidas.espacoCurto) {
            Circle()
                .fill(marcador)
                .frame(width: 6, height: 6)
            Text(texto)
                .font(Tipografia.corpoMenor)
                .foregroundStyle(cores.tinta3)
                .lineLimit(2)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(cores.papel2)
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio1))
    }

    private var marcador: Color {
        switch tom {
        case .ok: cores.ok
        case .atencao: cores.atencao
        case .critico: cores.critico
        case .info: cores.info
        case .neutro: cores.tinta4
        }
    }
}

/// Número grande centrado — a `.sc-hero` do site.
///
/// Borda, fundo `--p2` e o número na família de títulos com entrelinha apertada.
/// O complemento (`/40`) sai menor e mais claro: é denominador, não medida.
struct Destaque: View {
    @Environment(\.cores) private var cores
    let rotulo: String
    let valor: String
    var complemento: String?
    var apoio: String?
    var corDoValor: Color?

    var body: some View {
        VStack(spacing: 2) {
            Text(rotulo)
                .font(Tipografia.corpoMenor)
                .foregroundStyle(cores.tinta3)
                .lineLimit(1)
            HStack(alignment: .bottom, spacing: 0) {
                Text(valor)
                    .font(Tipografia.display)
                    .foregroundStyle(corDoValor ?? cores.tinta)
                    .lineLimit(1)
                if let complemento {
                    Text(complemento)
                        .font(Tipografia.secao)
                        .foregroundStyle(cores.tinta4)
                        .lineLimit(1)
                        .padding(.bottom, 4)
                }
            }
            if let apoio {
                Text(apoio)
                    .font(Tipografia.monoMiudo)
                    .foregroundStyle(cores.tinta3)
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 14)
        .background(cores.papel2)
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio2).stroke(cores.linha, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio2))
    }
}
