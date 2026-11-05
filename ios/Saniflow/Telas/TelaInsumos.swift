import SwiftData
import SwiftUI
import SaniflowKit

/// Insumos da unidade: preço, composição nutricional e alergênicos.
///
/// Espelha a lista de `TelaInsumos.kt`. Custo e dado nutricional são da
/// responsável técnica e da nutricionista, como no Android; a cozinha vê o
/// aviso de acesso restrito. Nesta versão do iOS a lista é de consulta: o
/// cadastro e a edição do insumo seguem no portal e no Android, e o que muda lá
/// chega aqui na próxima sincronização.
struct TelaInsumos: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var insumos: [Insumo] = []
    @State private var busca = ""
    @State private var aberto: Id?

    private var visiveis: [Insumo] {
        let termo = Recall.chave(busca)
        return termo.isEmpty ? insumos : insumos.filter { Recall.chave($0.nome).contains(termo) }
    }

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Insumos", subtitulo: "Custos, composição nutricional e alergênicos")
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if !sessao.perfil.veCusto {
                    EstadoVazio(titulo: "Acesso técnico restrito",
                                detalhe: "Custos e dados nutricionais ficam disponíveis para a responsável técnica e a nutricionista.")
                } else if insumos.isEmpty {
                    EstadoVazio(titulo: "Nenhum insumo cadastrado",
                                detalhe: "Cadastre os ingredientes no portal, em Fichas técnicas, para alimentar custos e rótulos.")
                } else {
                    resumo
                    CampoDeGestao(rotulo: "Buscar insumo", valor: $busca, dica: "Leite, farinha, ovos")
                    SecaoDeGestao(titulo: visiveis.count == 1 ? "1 ingrediente" : "\(visiveis.count) ingredientes",
                                  detalhe: "Preço e composição das fichas. Toque para ver o detalhe.")
                    if visiveis.isEmpty {
                        EstadoVazio(titulo: "Nenhum resultado", detalhe: "Tente outro nome na busca.")
                    }
                    ForEach(visiveis) { insumo in
                        CartaoDoInsumo(insumo: insumo, aberto: aberto == insumo.id) {
                            withAnimation(.easeOut(duration: 0.15)) { aberto = aberto == insumo.id ? nil : insumo.id }
                        }
                    }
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

    /// O cartão escuro: o tamanho do almoxarifado e quantos pedem atenção na rotulagem.
    private var resumo: some View {
        let comAlergenico = insumos.filter { !$0.alergenicos.isEmpty || !$0.podeConter.isEmpty }.count
        let estimados = insumos.filter { $0.origemDaComposicao == .estimada }.count
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(insumos.count == 1 ? "1 insumo cadastrado" : "\(insumos.count) insumos cadastrados")
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                Text("\(comAlergenico) com alergênico declarado · \(estimados) com composição estimada")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Para cadastrar ou editar, use o portal.")
                    .font(FonteDeGestao.miudo)
                    .foregroundStyle(cores.noiteTexto)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { insumos = []; return }
        insumos = Repositorio(contexto: contexto, sessao: sessao).listaDeInsumos(daUnidade: unidade)
    }
}

private struct CartaoDoInsumo: View {
    @Environment(\.cores) private var cores
    let insumo: Insumo
    let aberto: Bool
    let aoTocar: () -> Void

    private var temAlerta: Bool { !insumo.alergenicos.isEmpty || !insumo.podeConter.isEmpty }

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Button(action: aoTocar) {
                    HStack(alignment: .top, spacing: Medidas.espaco) {
                        QuadroDeIcone(icone: "leaf", tom: temAlerta ? .atencao : .neutro)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(insumo.nome)
                                .font(FonteDeGestao.cabecalho)
                                .foregroundStyle(cores.tinta)
                                .fixedSize(horizontal: false, vertical: true)
                            Text(insumo.preco.rotulo).font(FonteDeGestao.mono).foregroundStyle(cores.tinta2)
                            Selo(texto: temAlerta ? "Alergênicos" : "Sem alertas", tom: temAlerta ? .atencao : .neutro)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: aberto ? "chevron.up" : "chevron.down")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(cores.tinta4)
                            .accessibilityHidden(true)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityValue(aberto ? "aberto" : "fechado")
                .accessibilityHint(aberto ? "Fecha o detalhe" : "Mostra composição e alergênicos")

                if aberto { detalhe }
            }
        }
    }

    @ViewBuilder
    private var detalhe: some View {
        Regua()
        let c = insumo.composicaoPor100
        let base = insumo.preco.por.unidade.sigla.lowercased().contains("l") ? "100 ml" : "100 g"
        Text("Composição por \(base)").font(FonteDeGestao.rotulo).foregroundStyle(cores.tinta2)
        LinhaDeValor(rotulo: "Valor energético", valor: "\(numero(c.valorEnergeticoKcal)) kcal")
        LinhaDeValor(rotulo: "Carboidratos", valor: "\(numero(c.carboidratosTotaisG)) g")
        LinhaDeValor(rotulo: "Proteínas", valor: "\(numero(c.proteinasG)) g")
        LinhaDeValor(rotulo: "Gorduras totais", valor: "\(numero(c.gordurasTotaisG)) g")
        LinhaDeValor(rotulo: "Sódio", valor: "\(numero(c.sodioMg)) mg")
        DetalheDeGestao(rotulo: "Contém", valor: lista(insumo.alergenicos), corDoValor: insumo.alergenicos.isEmpty ? nil : cores.critico)
        DetalheDeGestao(rotulo: "Pode conter", valor: lista(insumo.podeConter))
        DetalheDeGestao(rotulo: "Origem da composição",
                        valor: insumo.origemDaComposicao.rotulo + (insumo.referenciaDaComposicao.map { " · \($0)" } ?? ""))
        if insumo.transgenico { Selo(texto: "Transgênico", tom: .info) }
    }

    private func lista(_ alergenicos: Set<Alergenico>) -> String {
        let nomes = Alergenico.allCases.filter(alergenicos.contains).map(\.rotulo)
        return nomes.isEmpty ? "Nada declarado" : nomes.joined(separator: ", ")
    }

    private func numero(_ valor: Double) -> String {
        valor.formatted(.number.precision(.fractionLength(0...1)).locale(Locale(identifier: "pt_BR")))
    }
}
