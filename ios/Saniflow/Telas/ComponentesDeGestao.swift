import SwiftUI
import SaniflowKit

/// Peças das telas de gestão (equipamentos, manutenção, recolhimento,
/// fornecedores, insumos e alérgenos).
///
/// O padrão é o mesmo de `Componentes.swift` — cartão `papel` em `raio3`, chip e
/// campo em `raio2`, selo em pílula, um cartão `noite` por tela —, com uma
/// diferença: o texto daqui cresce com o tamanho de letra do sistema. As telas
/// de gestão são de leitura longa (chamado, motivo de recolhimento, documento
/// de fornecedor), e é nelas que a pessoa de cinquenta anos aumenta a letra.

/// Fontes do produto que acompanham o Dynamic Type (`relativeTo:`).
enum FonteDeGestao {
    private static let display = "BricolageGrotesque-Bold"
    private static let corpoRegular = "Figtree-Regular"
    private static let corpoSemibold = "Figtree-SemiBold"
    private static let monoMedio = "JetBrainsMono-Medium"

    /// Título da tela (34 no celular), como o `h1` da landing.
    static let titulo = Font.custom(display, size: 34, relativeTo: .largeTitle)
    /// Título de cartão e de seção.
    static let secao = Font.custom(display, size: 22, relativeTo: .title2)
    /// Título de linha e de cartão menor.
    static let cabecalho = Font.custom(corpoSemibold, size: 16, relativeTo: .headline)
    static let corpo = Font.custom(corpoRegular, size: 16, relativeTo: .body)
    static let corpoMenor = Font.custom(corpoRegular, size: 14, relativeTo: .subheadline)
    static let miudo = Font.custom(corpoRegular, size: 13, relativeTo: .footnote)
    /// Rótulo de campo e de grupo, em Figtree 600 e caixa normal.
    static let rotulo = Font.custom(corpoSemibold, size: 14, relativeTo: .subheadline)
    static let botao = Font.custom(corpoSemibold, size: 16, relativeTo: .body)
    /// Só dado: código de lote, data, temperatura.
    static let mono = Font.custom(monoMedio, size: 15, relativeTo: .body)
    static let monoMiudo = Font.custom(monoMedio, size: 12, relativeTo: .caption)
}

/// Cabeçalho das telas empilhadas: voltar, título grande e subtítulo.
///
/// As telas de gestão abrem em pilha com a barra de navegação escondida, como
/// as outras do aplicativo; o botão de voltar fica aqui, com rótulo para o
/// VoiceOver, porque o gesto de borda some junto com a barra.
struct CabecalhoDeGestao<Acessorio: View>: View {
    @Environment(\.cores) private var cores
    @Environment(\.dismiss) private var voltar
    let titulo: String
    var subtitulo: String?
    var mostrarVoltar = true
    @ViewBuilder var acessorio: () -> Acessorio

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if mostrarVoltar {
                Button { voltar() } label: {
                    Image(systemName: "chevron.left")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(cores.acento)
                        .frame(width: Medidas.alvoDeToque - 12, height: Medidas.alvoDeToque - 12, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Voltar")
            }
            HStack(alignment: .center, spacing: Medidas.espaco) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(titulo)
                        .font(FonteDeGestao.titulo)
                        .tracking(Tipografia.apertado(34))
                        .foregroundStyle(cores.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let subtitulo, !subtitulo.isEmpty {
                        Text(subtitulo)
                            .font(FonteDeGestao.corpoMenor)
                            .foregroundStyle(cores.tinta3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 0)
                acessorio()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espacoCurto)
        .padding(.bottom, Medidas.espaco)
        .larguraDeLeitura()
    }
}

extension CabecalhoDeGestao where Acessorio == EmptyView {
    init(titulo: String, subtitulo: String? = nil, mostrarVoltar: Bool = true) {
        self.init(titulo: titulo, subtitulo: subtitulo, mostrarVoltar: mostrarVoltar) { EmptyView() }
    }
}

/// Título de seção dentro da tela, com detalhe opcional embaixo.
struct SecaoDeGestao: View {
    @Environment(\.cores) private var cores
    let titulo: String
    var detalhe: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(titulo)
                .font(FonteDeGestao.secao)
                .tracking(Tipografia.apertado(22))
                .foregroundStyle(cores.tinta)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if let detalhe {
                Text(detalhe)
                    .font(FonteDeGestao.miudo)
                    .foregroundStyle(cores.tinta3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Texto de apoio de uma linha a várias, sem corte.
struct TextoDeApoio: View {
    @Environment(\.cores) private var cores
    let texto: String
    var tom: TomDeSelo = .neutro

    var body: some View {
        Text(texto)
            .font(FonteDeGestao.miudo)
            .foregroundStyle(cor)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var cor: Color {
        switch tom {
        case .critico: cores.critico
        case .atencao: cores.atencao
        case .ok: cores.ok
        case .info: cores.info
        case .neutro: cores.tinta3
        }
    }
}

/// Aviso de situação (sem sinal, cópia guardada): fundo `papel2`, bolinha de estado.
struct AvisoDeGestao: View {
    @Environment(\.cores) private var cores
    let texto: String
    var tom: TomDeSelo = .neutro

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Medidas.espacoCurto) {
            Circle().fill(marcador).frame(width: 10, height: 10).accessibilityHidden(true)
            Text(texto)
                .font(FonteDeGestao.corpoMenor)
                .foregroundStyle(tom == .critico ? cores.critico : cores.tinta2)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 10)
        .background(tom == .critico ? cores.criticoFundo : cores.papel2,
                    in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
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

/// Chip de escolha: urgência, periodicidade, janela de produção, filtro.
///
/// `raio2`, como o design system pede para chip, e o alvo de toque de 56pt do
/// aplicativo. Escolhido em `acentoFundo` com borda `acento`; o estado também
/// vai para o VoiceOver como "selecionado", não só na cor.
struct ChipDeGestao: View {
    @Environment(\.cores) private var cores
    let texto: String
    let escolhido: Bool
    var mono = false
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            HStack(spacing: 6) {
                if escolhido {
                    Image(systemName: "checkmark")
                        .font(.system(size: 13, weight: .semibold))
                        .accessibilityHidden(true)
                }
                Text(texto)
                    .font(mono ? FonteDeGestao.mono : FonteDeGestao.botao)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(escolhido ? cores.acento : cores.tinta)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .frame(minHeight: Medidas.alvoDeToque)
            .background(escolhido ? cores.acentoFundo : cores.papel,
                        in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                .stroke(escolhido ? cores.acento : cores.linhaForte, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(escolhido ? [.isButton, .isSelected] : .isButton)
    }
}

/// Chips em fluxo: quebram a linha quando não cabem, em vez de rolar de lado e
/// esconder a última opção — com a letra aumentada, "Trimestral" não cabe ao
/// lado de "Semestral".
struct FluxoDeChips: Layout {
    var espaco: CGFloat = Medidas.espacoCurto

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let largura = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, linha: CGFloat = 0, maior: CGFloat = 0
        for vista in subviews {
            let t = vista.sizeThatFits(ProposedViewSize(width: largura, height: nil))
            if x > 0, x + t.width > largura { x = 0; y += linha + espaco; linha = 0 }
            x += t.width + espaco
            linha = max(linha, t.height)
            maior = max(maior, x - espaco)
        }
        return CGSize(width: proposal.width ?? maior, height: y + linha)
    }

    func placeSubviews(in limites: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = limites.minX, y = limites.minY, linha: CGFloat = 0
        for vista in subviews {
            let t = vista.sizeThatFits(ProposedViewSize(width: limites.width, height: nil))
            if x > limites.minX, x + t.width > limites.maxX { x = limites.minX; y += linha + espaco; linha = 0 }
            vista.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: min(t.width, limites.width), height: t.height))
            x += t.width + espaco
            linha = max(linha, t.height)
        }
    }
}

/// Campo de texto com rótulo, de uma ou várias linhas, e o erro colado embaixo.
struct CampoDeGestao: View {
    @Environment(\.cores) private var cores
    let rotulo: String
    @Binding var valor: String
    var dica = ""
    var linhas = 1
    var erro: String?
    var apoio: String?
    var teclado: UIKeyboardType = .default
    var limite: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(rotulo)
                .font(FonteDeGestao.rotulo)
                .foregroundStyle(erro == nil ? cores.tinta2 : cores.critico)
            Group {
                if linhas > 1 {
                    TextField(dica, text: $valor, axis: .vertical).lineLimit(linhas...max(linhas, 8))
                } else {
                    TextField(dica, text: $valor)
                }
            }
            .font(FonteDeGestao.corpo)
            .foregroundStyle(cores.tinta)
            .keyboardType(teclado)
            .accessibilityLabel(rotulo)
            .padding(12)
            .frame(minHeight: Medidas.alvoDeToque)
            .background(cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                .stroke(erro == nil ? cores.linhaForte : cores.critico, lineWidth: 1))
            .onChange(of: valor) {
                if let limite, valor.count > limite { valor = String(valor.prefix(limite)) }
            }
            if let abaixo = erro ?? apoio {
                Text(abaixo)
                    .font(FonteDeGestao.miudo)
                    .foregroundStyle(erro == nil ? cores.tinta3 : cores.critico)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// Par rótulo e valor empilhados, que quebra linha em vez de cortar.
struct DetalheDeGestao: View {
    @Environment(\.cores) private var cores
    let rotulo: String
    let valor: String
    var corDoValor: Color?
    var mono = false

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(rotulo).font(FonteDeGestao.miudo).foregroundStyle(cores.tinta3)
            Text(valor)
                .font(mono ? FonteDeGestao.mono : FonteDeGestao.cabecalho)
                .foregroundStyle(corDoValor ?? cores.tinta)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// Botão compacto de ação dentro de um cartão ("Iniciar atendimento", "Resolver").
struct BotaoDaLinha: View {
    @Environment(\.cores) private var cores
    let texto: String
    var primario = false
    var habilitado = true
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            Text(texto)
                .font(FonteDeGestao.botao)
                .foregroundStyle(!habilitado ? cores.tinta4 : (primario ? Color.white : cores.tinta))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 14)
                .frame(maxWidth: .infinity, minHeight: Medidas.alvoDeToque)
                .background(primario && habilitado ? cores.acento : cores.papel,
                            in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                    .stroke(primario && habilitado ? Color.clear : cores.linhaForte, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
    }
}

/// Datas e horas no formato que a pessoa lê.
enum FormatoDeGestao {
    static func dataEHora(_ data: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "pt_BR")
        f.timeZone = Calendar.brasileiro.timeZone
        f.dateFormat = "dd/MM/yyyy HH:mm"
        return f.string(from: data)
    }

    static func dataEHora(millis: Int64?) -> String {
        guard let millis, millis > 0 else { return "" }
        return dataEHora(Date(timeIntervalSince1970: TimeInterval(millis) / 1000))
    }

    /// `2026-10-28T14:05:00Z` → `28/10 às 11:05` no fuso do aparelho; vazio quando não se lê.
    static func quando(iso: String?) -> String {
        guard let iso, let data = instante(iso) else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "pt_BR")
        f.dateFormat = "dd/MM 'às' HH:mm"
        return f.string(from: data)
    }

    static func instante(_ iso: String) -> Date? {
        let comFracao = ISO8601DateFormatter()
        comFracao.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return comFracao.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
    }

    /// `dd/MM/yyyy` de um texto ISO; `—` quando não se lê.
    static func dataBr(_ iso: String?) -> String { DataCivil(iso: iso)?.br ?? "—" }

    /// `3,5` ou `-0,25` vira número; vazio, nulo.
    static func numero(_ texto: String) -> Double? {
        let limpo = texto.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
            .replacingOccurrences(of: "−", with: "-")
        return limpo.isEmpty ? nil : Double(limpo)
    }

    /// `5` ou `-18,5`, para preencher o campo de faixa.
    static func campo(_ valor: Double?) -> String {
        guard let valor else { return "" }
        if valor.rounded() == valor, abs(valor) < 1e9 { return String(Int(valor)) }
        return String(valor).replacingOccurrences(of: ".", with: ",")
    }
}
