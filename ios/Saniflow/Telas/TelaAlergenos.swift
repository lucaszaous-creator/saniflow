import SwiftData
import SwiftUI
import SaniflowKit

/// Matriz de alérgenos da unidade ativa (G11), só leitura e sem rede.
///
/// Espelha `TelaAlergenos.kt`: montada no aparelho pelo núcleo
/// (`MatrizDeAlergenos`) a partir das fichas e dos insumos guardados — a mesma
/// regra do portal e da página pública por QR. O filtro "sem …" responde à
/// pergunta do salão ("o que não tem glúten?"); a ficha incompleta nunca passa
/// nele, porque ausência de marca não é garantia de ausência.
struct TelaAlergenos: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var matriz: MatrizDeAlergenos.Matriz?
    @State private var filtro: [String] = []

    /// Os grupos que a cozinha mais pergunta, mais os que aparecem na unidade.
    private static let frequentes = ["GLUTEN", "LEITE", "OVOS", "SOJA", "AMENDOIM", "PEIXES", "CRUSTACEOS", "CASTANHAS"]

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Alérgenos", subtitulo: sessao.nomeDaUnidadeAtual.isEmpty ? "Unidade ativa" : sessao.nomeDaUnidadeAtual)
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if sessao.unidadeAtual == nil {
                    EstadoVazio(titulo: "Escolha uma unidade",
                                detalhe: "A matriz de alérgenos é montada para a unidade ativa. Escolha a unidade no Início.")
                } else if let matriz {
                    conteudo(matriz)
                } else {
                    EstadoVazio(titulo: "Montando a matriz", detalhe: "Lendo as fichas e os insumos deste aparelho.")
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
        .refreshable { carregar() }
    }

    @ViewBuilder
    private func conteudo(_ matriz: MatrizDeAlergenos.Matriz) -> some View {
        let visiveis = filtro.isEmpty ? matriz.linhas : matriz.sem(filtro)
        let opcoes = matriz.grupos.filter { Self.frequentes.contains($0.codigo) || matriz.gruposComOcorrencia.contains($0.codigo) }

        CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text("Informação conforme fichas técnicas cadastradas; em caso de alergia grave, confirme com a equipe.")
                    .font(FonteDeGestao.cabecalho)
                    .foregroundStyle(Color.white)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Montada das fichas e dos insumos deste aparelho (RDC 727/2022). O QR para o salão é criado pela gestão no portal.")
                    .font(FonteDeGestao.miudo)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)

        SecaoDeGestao(titulo: "Mostrar só preparações sem")
        FluxoDeChips {
            ForEach(opcoes, id: \.codigo) { g in
                ChipDeGestao(texto: g.rotulo.lowercased(), escolhido: filtro.contains(g.codigo)) {
                    if let i = filtro.firstIndex(of: g.codigo) { filtro.remove(at: i) } else { filtro.append(g.codigo) }
                }
            }
        }
        TextoDeApoio(texto: legenda(matriz, visiveis: visiveis))

        ForEach(visiveis) { linha in
            CartaoDaPreparacao(linha: linha, matriz: matriz)
        }
    }

    private func legenda(_ matriz: MatrizDeAlergenos.Matriz, visiveis: [MatrizDeAlergenos.Linha]) -> String {
        if matriz.linhas.isEmpty { return "Nenhuma ficha técnica vigente nesta unidade." }
        if filtro.isEmpty { return matriz.linhas.count == 1 ? "1 preparação." : "\(matriz.linhas.count) preparações." }
        let nomes = filtro.map { matriz.rotulo($0).lowercased() }.joined(separator: ", ")
        return "\(visiveis.count) de \(matriz.linhas.count) sem \(nomes). Ficha incompleta fica fora do filtro."
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { matriz = nil; return }
        matriz = Repositorio(contexto: contexto, sessao: sessao).matrizDeAlergenos(daUnidade: unidade)
    }
}

private struct CartaoDaPreparacao: View {
    @Environment(\.cores) private var cores
    let linha: MatrizDeAlergenos.Linha
    let matriz: MatrizDeAlergenos.Matriz

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: Medidas.espacoCurto) {
                        titulo
                        Spacer(minLength: 0)
                        if linha.incompleta { Selo(texto: "Ficha incompleta", tom: .atencao) }
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        titulo
                        if linha.incompleta { Selo(texto: "Ficha incompleta", tom: .atencao) }
                    }
                }
                if !linha.contem.isEmpty {
                    DetalheDeGestao(rotulo: "Contém", valor: nomes(linha.contem), corDoValor: cores.critico)
                }
                if !linha.podeConter.isEmpty {
                    DetalheDeGestao(rotulo: "Pode conter", valor: nomes(linha.podeConter))
                }
                if linha.contem.isEmpty && linha.podeConter.isEmpty {
                    TextoDeApoio(texto: linha.incompleta
                                 ? "Há ingrediente sem insumo cadastrado: confirme antes de servir."
                                 : "Nenhum alérgeno declarado nos insumos.")
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(descricao)
    }

    private var titulo: some View {
        Text(linha.nome)
            .font(FonteDeGestao.secao)
            .tracking(Tipografia.apertado(22))
            .foregroundStyle(cores.tinta)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func nomes(_ codigos: [String]) -> String { codigos.map(matriz.rotulo).joined(separator: ", ") }

    private var descricao: String {
        var partes = [linha.nome]
        if !linha.contem.isEmpty { partes.append("Contém \(nomes(linha.contem))") }
        if !linha.podeConter.isEmpty { partes.append("Pode conter \(nomes(linha.podeConter))") }
        if linha.incompleta { partes.append("Ficha incompleta") }
        if linha.contem.isEmpty && linha.podeConter.isEmpty && !linha.incompleta { partes.append("Nenhum alérgeno declarado") }
        return partes.joined(separator: ". ")
    }
}
