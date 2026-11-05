import SwiftUI

/// Peças reaproveitadas nas doze telas.
///
/// O padrão é o da landing (`design-system/README.md`): fundo `papel2`, cartões
/// `papel` de raio 24 com borda `linha`, títulos grandes em Bricolage e cor só
/// quando ela diz alguma coisa. Concentrar isso aqui é o que impede que cada
/// tela invente a própria borda e o produto vire uma colcha.

/// Conteúdo de lista e formulário centrado e limitado a
/// `Medidas.larguraDeLeitura` no iPad; no iPhone (classe compacta) não muda nada.
///
/// Vai no conteúdo de dentro da `ScrollView`, e não nela: a rolagem e o fundo
/// continuam de ponta a ponta, só a coluna de cartões fica na largura de
/// leitura. A árvore é a mesma nas duas classes (só o valor do `frame` muda),
/// então girar o iPad ou abrir em Split View não perde a rolagem nem o estado.
///
///     ScrollView {
///         LazyVStack { ... }
///             .larguraDeLeitura()
///     }
struct LarguraDeLeitura: ViewModifier {
    @Environment(\.horizontalSizeClass) private var classe
    var maxima: CGFloat = Medidas.larguraDeLeitura

    func body(content: Content) -> some View {
        content
            .frame(maxWidth: classe == .regular ? maxima : .infinity)
            .frame(maxWidth: .infinity)
    }
}

extension View {
    /// Ver `LarguraDeLeitura`.
    func larguraDeLeitura(_ maxima: CGFloat = Medidas.larguraDeLeitura) -> some View {
        modifier(LarguraDeLeitura(maxima: maxima))
    }
}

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

/// Linha que vira pilha quando o texto cresce.
///
/// No tamanho de texto comum, conteúdo à esquerda e acessório (selo, prazo,
/// leitura, botão) à direita. Nos tamanhos de acessibilidade a mesma linha lado
/// a lado cortaria o nome do produto ou o número; o acessório desce para baixo
/// do conteúdo e os dois ficam inteiros.
struct LinhaAdaptavel<Principal: View, Acessorio: View>: View {
    @Environment(\.dynamicTypeSize) private var tamanhoDoTexto
    var espaco: CGFloat = Medidas.espaco
    var alinhamento: VerticalAlignment = .center
    @ViewBuilder var principal: () -> Principal
    @ViewBuilder var acessorio: () -> Acessorio

    var body: some View {
        if tamanhoDoTexto.isAccessibilitySize {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                principal()
                acessorio()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            HStack(alignment: alinhamento, spacing: espaco) {
                principal()
                Spacer(minLength: Medidas.espacoCurto)
                acessorio()
            }
        }
    }
}

/// Botão quadrado do contador (− e +): borda visível, alvo de 48pt que cresce
/// com o texto e o rótulo de acessibilidade dizendo o que muda.
struct BotaoDeContador: View {
    @Environment(\.cores) private var cores
    @Environment(\.isEnabled) private var habilitado
    @ScaledMetric(relativeTo: .body) private var lado: CGFloat = 48
    let icone: String
    var cheio = false
    let descricao: String
    var valor: String?
    let aoTocar: () -> Void

    var body: some View {
        let forma = RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
        let ativo = cheio && habilitado
        Button(action: aoTocar) {
            Image(systemName: icone)
                .font(Tipografia.botao.weight(.semibold))
                .foregroundStyle(ativo ? Color.white : (habilitado ? cores.tinta : cores.tinta4))
                .frame(width: lado, height: lado)
                .background(ativo ? cores.acento : cores.papel, in: forma)
                .overlay(forma.stroke(ativo ? cores.acento : cores.linhaForte, lineWidth: 1.5))
                .contentShape(forma)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(descricao)
        .accessibilityValue(valor ?? "")
    }
}

/// Rótulo de seção e de campo.
///
/// O nome ficou do tempo em que era mono em caixa alta, como o `01 O PROBLEMA`
/// da landing. O design system proíbe esse rótulo no aplicativo — parece gerado
/// —, e agora ele sai em Figtree 600, na caixa em que foi escrito.
struct RotuloMono: View {
    @Environment(\.cores) private var cores
    let texto: String
    var cor: Color?

    init(_ texto: String, cor: Color? = nil) {
        self.texto = texto
        self.cor = cor
    }

    var body: some View {
        Text(texto)
            .font(Tipografia.rotulo)
            .foregroundStyle(cor ?? cores.tinta2)
    }
}

/// Título de cartão ou de seção — `Pendências`, `Turno da manhã`.
///
/// Bricolage 700 em 22pt com o espaçamento apertado da landing; o acessório à
/// direita é o selo de contagem ou o atalho da seção.
struct TituloDeSecao<Acessorio: View>: View {
    @Environment(\.cores) private var cores
    let titulo: String
    var cor: Color?
    @ViewBuilder var acessorio: () -> Acessorio

    var body: some View {
        LinhaAdaptavel {
            Text(titulo)
                .font(Tipografia.secao)
                .tracking(Tipografia.apertado(22))
                .foregroundStyle(cor ?? cores.tinta)
                .lineLimit(3)
                .accessibilityAddTraits(.isHeader)
        } acessorio: {
            acessorio()
        }
    }
}

extension TituloDeSecao where Acessorio == EmptyView {
    init(titulo: String, cor: Color? = nil) {
        self.init(titulo: titulo, cor: cor) { EmptyView() }
    }
}

/// Cartão do padrão: `papel`, raio 24, borda `linha`.
///
/// `preenchimento` zero serve às listas com régua, cujas linhas já trazem a
/// própria margem; o recorte no raio impede que o fundo tonal de uma linha vaze
/// pelo canto.
struct Cartao<Conteudo: View>: View {
    @Environment(\.cores) private var cores
    var preenchimento: CGFloat = Medidas.margem
    var fundo: Color?
    var borda: Color?
    @ViewBuilder var conteudo: () -> Conteudo

    var body: some View {
        let forma = RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous)
        VStack(alignment: .leading, spacing: 0) {
            conteudo()
        }
        .padding(preenchimento)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(fundo ?? cores.papel, in: forma)
        .clipShape(forma)
        .overlay(forma.stroke(borda ?? cores.linha, lineWidth: 1))
    }
}

/// O cartão escuro da tela — um por tela, para dar ritmo.
///
/// Fundo `noite`, texto branco e `noiteTexto`, destaque em `menta`. Serve à
/// visita em andamento, como no mockup aprovado.
struct CartaoNoite<Conteudo: View>: View {
    @Environment(\.cores) private var cores
    @ViewBuilder var conteudo: () -> Conteudo

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            conteudo()
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(cores.noite, in: RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous))
        .environment(\.colorScheme, .dark)
    }
}

/// Pílula sobre o cartão `noite`: `menta` sobre `menta` translúcida.
struct SeloNoite: View {
    @Environment(\.cores) private var cores
    let texto: String

    var body: some View {
        Text(texto)
            .font(Tipografia.selo)
            .foregroundStyle(cores.menta)
            .lineLimit(1)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(cores.menta.opacity(0.16), in: Capsule())
    }
}

/// Ícone de traço em quadro arredondado de 40pt, no fundo claro do estado.
struct QuadroDeIcone: View {
    @Environment(\.cores) private var cores
    @ScaledMetric(relativeTo: .body) private var lado: CGFloat = 40
    @ScaledMetric(relativeTo: .body) private var tamanhoDoIcone: CGFloat = 18
    let icone: String
    var tom: TomDeSelo = .neutro

    var body: some View {
        Image(systemName: icone)
            .font(.system(size: tamanhoDoIcone, weight: .medium))
            .foregroundStyle(frente)
            .frame(width: lado, height: lado)
            .background(fundo, in: RoundedRectangle(cornerRadius: Medidas.raio1, style: .continuous))
            .accessibilityHidden(true)
    }

    private var frente: Color {
        switch tom {
        case .neutro: cores.acento
        case .ok: cores.ok
        case .atencao: cores.atencao
        case .critico: cores.critico
        case .info: cores.info
        }
    }

    /// O crítico já vem num cartão `criticoFundo`; o quadro sai em papel para
    /// não sumir no fundo do próprio cartão.
    private var fundo: Color {
        switch tom {
        case .neutro: cores.acentoFundo
        case .ok: cores.okFundo
        case .atencao: cores.atencaoFundo
        case .critico: cores.papel
        case .info: cores.infoFundo
        }
    }
}

enum TomDeSelo { case neutro, ok, atencao, critico, info }

/// Pílula de estado: `ok`, `desvio`, `−1d`, `92%`.
///
/// Raio total, Figtree 600 em 13pt. O crítico vem cheio — `critico` com o texto
/// em `papel`, que é branco no tema claro —, os outros em fundo claro com o
/// texto escuro da mesma cor.
struct Selo: View {
    @Environment(\.cores) private var cores
    let texto: String
    var tom: TomDeSelo = .neutro
    /// O que o VoiceOver lê no lugar do texto curto: `−1d` vira "vencido há 1 dia".
    var descricao: String?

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
        case .critico: cores.critico
        case .info: cores.infoFundo
        }
    }

    var body: some View {
        Text(texto)
            .font(Tipografia.selo)
            .foregroundStyle(tom == .critico ? cores.papel : frente)
            .lineLimit(1)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(fundo, in: Capsule())
            .accessibilityLabel(descricao ?? texto)
    }
}

/// O prazo curto da lista (`−2d`, `hoje`, `3d`) dito por extenso, para o
/// VoiceOver não ler "menos dois dê".
func descricaoDoPrazo(_ curto: String) -> String {
    if curto == "hoje" { return "vence hoje" }
    guard curto.hasSuffix("d") else { return curto }
    let numero = curto.dropLast()
    if numero.hasPrefix("−") || numero.hasPrefix("-"), let dias = Int(numero.dropFirst()) {
        return dias == 1 ? "vencido há 1 dia" : "vencido há \(dias) dias"
    }
    if let dias = Int(numero) {
        return dias == 1 ? "vence em 1 dia" : "vence em \(dias) dias"
    }
    return curto
}

/// Indicador — rótulo, ícone em quadro e número grande em Bricolage.
///
/// O indicador crítico ganha o fundo `criticoFundo` com a borda `criticoBorda`;
/// o número continua acompanhado do rótulo, porque cor sozinha não diz estado.
struct CartaoDeMetrica: View {
    @Environment(\.cores) private var cores
    let rotulo: String
    let valor: String
    var corDoValor: Color?
    /// SF Symbol de traço, mostrado em quadro de 40pt à direita do rótulo.
    var icone: String?
    var tom: TomDeSelo = .neutro
    var aoTocar: (() -> Void)?

    private var critico: Bool { tom == .critico }

    var body: some View {
        let forma = RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous)
        let conteudo = VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: Medidas.espacoCurto) {
                Text(rotulo)
                    .font(Tipografia.rotulo)
                    .foregroundStyle(critico ? cores.critico : cores.tinta2)
                    .lineLimit(2)
                Spacer(minLength: 0)
                if let icone {
                    QuadroDeIcone(icone: icone, tom: tom)
                }
            }
            Text(valor)
                .font(Tipografia.numero)
                .tracking(Tipografia.apertado(38))
                .foregroundStyle(corDoValor ?? (critico ? cores.critico : cores.tinta))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .frame(minHeight: Medidas.alvoDeToque)
        .background(critico ? cores.criticoFundo : cores.papel, in: forma)
        .overlay(forma.stroke(critico ? cores.criticoBorda : cores.linha, lineWidth: 1))
        .contentShape(forma)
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
///
/// `acento` com o brilho azul suave da landing
/// (`0 10px 24px -10px rgba(29,78,216,.6)`); desabilitado perde o brilho.
struct BotaoPrimario: View {
    @Environment(\.cores) private var cores
    let texto: String
    var habilitado = true
    /// SF Symbol de traço antes do texto, como o `+` de "Registrar leitura".
    var icone: String?
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            HStack(spacing: Medidas.espacoCurto) {
                if let icone {
                    Image(systemName: icone)
                        .font(Tipografia.botao.weight(.semibold))
                        .accessibilityHidden(true)
                }
                Text(texto)
                    .font(Tipografia.botao)
                    .multilineTextAlignment(.center)
            }
            .foregroundStyle(habilitado ? Color.white : cores.tinta4)
            .padding(.horizontal, Medidas.espaco)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity)
            .frame(minHeight: Medidas.alvoDeToque)
            .background(
                habilitado ? cores.acento : cores.papel3,
                in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
            )
            .shadow(
                color: habilitado ? cores.acento.opacity(0.35) : .clear,
                radius: 10, x: 0, y: 8
            )
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
    }
}

/// Botão secundário — branco com borda `linhaForte`.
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
                .multilineTextAlignment(.center)
                .padding(.horizontal, Medidas.espaco)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity)
                .frame(minHeight: Medidas.alvoDeToque)
                .background(
                    cores.papel,
                    in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                        .stroke(cores.linhaForte, lineWidth: 1)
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
        LinhaAdaptavel {
            HStack(spacing: Medidas.espaco) {
                if let marcador {
                    // Bolinha de estado de 10pt, como na linha de pendência.
                    Circle()
                        .fill(marcador)
                        .frame(width: 10, height: 10)
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Tipografia.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)
                        .lineLimit(3)
                    if let detalhe {
                        Text(detalhe)
                            .font(Tipografia.miudo)
                            .foregroundStyle(cores.tinta3)
                            .lineLimit(3)
                    }
                }
            }
        } acessorio: {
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
    /// Trilho; sem ele, `acentoFundo` sob o acento e `papel3` sob outra cor.
    var trilho: Color?
    var altura: CGFloat = 6

    var body: some View {
        GeometryReader { medida in
            ZStack(alignment: .leading) {
                Capsule().fill(trilho ?? (cor == nil ? cores.acentoFundo : cores.papel3))
                Capsule()
                    .fill(cor ?? cores.acento)
                    .frame(width: medida.size.width * min(max(progresso, 0), 1))
            }
        }
        .frame(height: altura)
        .clipShape(Capsule())
        .accessibilityHidden(true)
    }
}

/// Barra de temperatura — trilho no fundo claro do estado e preenchimento na
/// cor dele: `acento` na faixa, `ambar` perto do limite, `coral` fora.
///
/// Sem leitura, o trilho sai listrado e tracejado: vazio de verdade, e não uma
/// barra curta que pareceria leitura baixa. O texto do estado fica na linha;
/// a barra é só reforço e sai da leitura de acessibilidade.
struct BarraDeTemperatura: View {
    @Environment(\.cores) private var cores

    enum Estado { case naFaixa, pertoDoLimite, foraDaFaixa, semLeitura }

    let estado: Estado
    /// De 0 a 1: onde a leitura cai na escala do equipamento.
    var preenchimento: Double = 0

    var body: some View {
        Group {
            if estado == .semLeitura {
                ZStack {
                    Capsule().fill(cores.papel)
                    Listras().fill(cores.linha2)
                }
                .clipShape(Capsule())
                .overlay(Capsule().strokeBorder(cores.linhaForte, style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
            } else {
                GeometryReader { medida in
                    ZStack(alignment: .leading) {
                        Capsule().fill(trilho)
                        Capsule()
                            .fill(cor)
                            .frame(width: max(medida.size.height, medida.size.width * min(max(preenchimento, 0), 1)))
                    }
                }
                .clipShape(Capsule())
            }
        }
        .frame(height: 10)
        .accessibilityHidden(true)
    }

    private var cor: Color {
        switch estado {
        case .naFaixa: cores.acento
        case .pertoDoLimite: cores.ambar
        case .foraDaFaixa: cores.coral
        case .semLeitura: cores.linha2
        }
    }

    private var trilho: Color {
        switch estado {
        case .naFaixa: cores.acentoFundo
        case .pertoDoLimite: cores.atencaoFundo
        case .foraDaFaixa: cores.criticoFundo
        case .semLeitura: cores.papel
        }
    }
}

/// Listras diagonais a 45°, de 6pt, para o trilho sem leitura.
private struct Listras: Shape {
    var passo: CGFloat = 12

    func path(in rect: CGRect) -> Path {
        var caminho = Path()
        let altura = rect.height
        var x = rect.minX - altura
        while x < rect.maxX {
            caminho.move(to: CGPoint(x: x, y: rect.maxY))
            caminho.addLine(to: CGPoint(x: x + altura, y: rect.minY))
            caminho.addLine(to: CGPoint(x: x + altura + passo / 2, y: rect.minY))
            caminho.addLine(to: CGPoint(x: x + passo / 2, y: rect.maxY))
            caminho.closeSubpath()
            x += passo
        }
        return caminho
    }
}

/// Linha de pendência do padrão.
///
/// Fundo `papel2` (crítica em `criticoFundo`), bolinha de 10pt da cor do
/// estado, título, detalhe e, à direita, o valor em mono ou a pílula. Vai
/// dentro de um `Cartao`, com 8pt entre uma linha e outra.
struct LinhaDePendencia<Acessorio: View>: View {
    @Environment(\.cores) private var cores
    let titulo: String
    var detalhe: String?
    var tom: TomDeSelo = .neutro
    /// Só a linha crítica muda de fundo; as outras ficam em `papel2`.
    var destacada = false
    @ViewBuilder var acessorio: () -> Acessorio

    var body: some View {
        LinhaAdaptavel {
            HStack(spacing: Medidas.espaco) {
                Circle()
                    .fill(marcador)
                    .frame(width: 10, height: 10)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Tipografia.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)
                        .lineLimit(3)
                    if let detalhe {
                        Text(detalhe)
                            .font(Tipografia.miudo)
                            .foregroundStyle(destacada ? cores.critico : cores.tinta3)
                            .lineLimit(3)
                    }
                }
            }
        } acessorio: {
            acessorio()
        }
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 10)
        .frame(minHeight: 64)
        .background(
            destacada ? cores.criticoFundo : cores.papel2,
            in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
        )
        .contentShape(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
    }

    private var marcador: Color {
        switch tom {
        case .critico: cores.critico
        case .atencao: cores.ambarForte
        case .ok: cores.ok
        case .info: cores.info
        case .neutro: cores.tinta4
        }
    }
}

extension LinhaDePendencia where Acessorio == EmptyView {
    init(titulo: String, detalhe: String? = nil, tom: TomDeSelo = .neutro, destacada: Bool = false) {
        self.init(titulo: titulo, detalhe: detalhe, tom: tom, destacada: destacada) { EmptyView() }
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
            Text(titulo)
                .font(Tipografia.secao)
                .tracking(Tipografia.apertado(22))
                .foregroundStyle(cores.tinta)
                .multilineTextAlignment(.center)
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
            Circle().fill(cores.ambarForte).frame(width: 10, height: 10)
                .accessibilityHidden(true)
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
        .background(cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                .stroke(cores.linhaForte, lineWidth: 1)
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
                .font(Tipografia.botao)
                .foregroundStyle(
                    habilitado ? (escolhido ? (cor ?? cores.acento) : cores.tinta) : cores.tinta4
                )
                .multilineTextAlignment(.center)
                .padding(.horizontal, Medidas.espacoCurto)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity)
                .frame(minHeight: Medidas.alvoDeToque)
                .background(
                    escolhido ? (fundo ?? cores.acentoFundo) : cores.papel,
                    in: RoundedRectangle(cornerRadius: Medidas.raio2)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: Medidas.raio2)
                        .stroke(escolhido ? (cor ?? cores.acento) : cores.linhaForte, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
        .accessibilityAddTraits(escolhido ? .isSelected : [])
    }
}

/// Cabeçalho de tela, com título à esquerda e um indicador opcional à direita.
struct CabecalhoDeTela<Acessorio: View>: View {
    @Environment(\.cores) private var cores
    let titulo: String
    var subtitulo: String?
    @ViewBuilder var acessorio: () -> Acessorio

    /// Título grande em Bricolage, como o `h1` da landing (34 a 36 no celular).
    ///
    /// Sem fundo próprio e sem régua: o cabeçalho é parte da página, que é
    /// `papel2` nas abas, e não uma barra em cima dela.
    var body: some View {
        LinhaAdaptavel {
            VStack(alignment: .leading, spacing: 4) {
                Text(titulo)
                    .font(Tipografia.display)
                    .tracking(Tipografia.apertado(34))
                    .foregroundStyle(cores.tinta)
                    .lineLimit(3)
                    .minimumScaleFactor(0.75)
                    .accessibilityAddTraits(.isHeader)
                if let subtitulo {
                    Text(subtitulo)
                        .font(Tipografia.corpoMenor)
                        .foregroundStyle(cores.tinta3)
                        .lineLimit(3)
                }
            }
        } acessorio: {
            acessorio()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espacoLongo)
        .padding(.bottom, Medidas.espaco)
        .frame(minHeight: Medidas.alvoDeToque)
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
                .font(Tipografia.rotulo)
                .foregroundStyle(erro == nil ? cores.tinta2 : cores.critico)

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
            .background(
                habilitado ? cores.papel : cores.papel3,
                in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                    .stroke(erro == nil ? cores.linhaForte : cores.critico, lineWidth: 1)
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
        // Lado a lado quando os rótulos cabem inteiros; com letra grande, uma
        // opção por linha, em vez de cortar "60 × 40 mm" no meio.
        ViewThatFits(in: .horizontal) {
            trilho(HStackLayout(spacing: 2), larguraIdeal: true)
            trilho(VStackLayout(spacing: 2), larguraIdeal: false)
        }
    }

    private func trilho<L: Layout>(_ layout: L, larguraIdeal: Bool) -> some View {
        // `.sc-seg` do site: trilho em `--p3`, 2pt de folga, e o escolhido em
        // papel branco com sombra — não em acento sólido. A diferença importa: o
        // acento sólido pesa como botão de ação, e isto é escolha de leitura.
        layout {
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
                        .lineLimit(larguraIdeal ? 1 : nil)
                        .fixedSize(horizontal: larguraIdeal, vertical: false)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity)
                        .frame(minHeight: Medidas.alvoDeToque - 4)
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

/// Linha de validade, na gramática da linha de pendência.
///
/// Bolinha de 10pt, fundo `papel2` (vencido em `criticoFundo`) e o prazo em
/// mono à direita, na cor do estado. A cor aparece três vezes — bolinha, fundo
/// e prazo — porque esta é a lista que a cozinha varre de luva, com pressa; o
/// prazo em texto continua dizendo o estado sem depender dela.
///
/// Sem faixa colorida à esquerda: o design system a reserva ao aviso de
/// reprovação por item crítico.
struct LinhaDeValidade: View {
    @Environment(\.cores) private var cores
    let titulo: String
    let detalhe: String
    let prazo: String
    let tom: TomDeSelo

    var body: some View {
        LinhaAdaptavel {
            HStack(spacing: Medidas.espaco) {
                Circle()
                    .fill(marcador)
                    .frame(width: 10, height: 10)
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Tipografia.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)
                        .lineLimit(3)
                    Text(detalhe)
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(tom == .critico ? cores.critico : cores.tinta3)
                        .lineLimit(2)
                }
            }
        } acessorio: {
            Text(prazo)
                .font(Tipografia.monoForte)
                .foregroundStyle(frente)
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 10)
        .frame(minHeight: 64)
        .background(fundo, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        // Uma leitura só: "Frango desfiado, L-0412 · Freezer 1, vence em 2 dias".
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo), \(detalhe), \(descricaoDoPrazo(prazo))")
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
        case .ok: cores.ok
        case .neutro: cores.tinta3
        }
    }

    private var fundo: Color {
        tom == .critico ? cores.criticoFundo : cores.papel2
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
            // Rótulo e valor na mesma linha quando cabem; com letra grande o
            // valor desce para baixo do rótulo, inteiro.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Medidas.espaco) {
                    rotuloTexto.fixedSize()
                    Spacer(minLength: 0)
                    valorTexto.fixedSize()
                }
                VStack(alignment: .leading, spacing: 2) {
                    rotuloTexto
                    valorTexto
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.vertical, 7)
            .accessibilityElement(children: .combine)
            Regua()
        }
    }

    private var rotuloTexto: some View {
        Text(rotulo)
            .font(Tipografia.corpoMenor)
            .foregroundStyle(cores.tinta3)
    }

    private var valorTexto: some View {
        Text(valor)
            .font(Tipografia.mono)
            .foregroundStyle(corDoValor ?? cores.tinta)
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
                .frame(width: 10, height: 10)
                .accessibilityHidden(true)
            Text(texto)
                .font(Tipografia.corpoMenor)
                .foregroundStyle(cores.tinta2)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 10)
        .background(cores.papel2, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
    }

    private var marcador: Color {
        switch tom {
        case .ok: cores.ok
        case .atencao: cores.ambarForte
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
                .multilineTextAlignment(.center)
            HStack(alignment: .bottom, spacing: 0) {
                Text(valor)
                    .font(Tipografia.numero)
                    .tracking(Tipografia.apertado(38))
                    .foregroundStyle(corDoValor ?? cores.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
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
                    .multilineTextAlignment(.center)
            }
        }
        .accessibilityElement(children: .combine)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 16)
        .background(cores.papel2, in: RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous)
                .stroke(cores.linha, lineWidth: 1)
        )
    }
}
