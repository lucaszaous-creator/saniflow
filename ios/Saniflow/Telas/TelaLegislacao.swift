import SwiftUI
import SaniflowKit

/// Legislação: o mesmo catálogo do portal, empacotado no aplicativo e lido sem
/// rede (docs/plano-ondas-1-4.md, item 8).
///
/// Espelha `TelaLegislacao.kt`: busca sem acento, filtros de esfera, tema e
/// situação, as mudanças programadas no alto e o detalhe de cada norma
/// (`TelaNorma`) empilhado.
struct TelaLegislacao: View {
    @Environment(\.cores) private var cores

    @State private var leitura: Result<CatalogoDeLegislacao, Error>?
    @State private var busca = ""
    @State private var esfera: FiltroDeEsfera = .todas
    @State private var tema: String?
    @State private var situacao: FiltroDeSituacao = .todas

    private var hoje: DataCivil { DataCivil(.now) }

    var body: some View {
        ScrollView {
            switch leitura {
            case nil:
                CabecalhoDeGestao(titulo: "Legislação")
                EstadoVazio(titulo: "Carregando a legislação", detalhe: "Um instante.")
            case .failure?:
                CabecalhoDeGestao(titulo: "Legislação")
                EstadoVazio(titulo: "Não foi possível abrir a legislação",
                            detalhe: "Feche e abra a tela de novo. Se continuar, reinstale o app pela loja.")
            case let .success(catalogo)?:
                CabecalhoDeGestao(titulo: "Legislação", subtitulo: "Situação conferida em \(Legislacao.dataBr(catalogo.conferidaEm))")
                lista(catalogo)
                    .padding(.horizontal, Medidas.margem)
                    .padding(.bottom, Medidas.espacoLongo)
                    .larguraDeLeitura()
            }
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
    }

    private var filtrando: Bool { !busca.trimmingCharacters(in: .whitespaces).isEmpty || esfera != .todas || tema != nil || situacao != .todas }

    @ViewBuilder
    private func lista(_ catalogo: CatalogoDeLegislacao) -> some View {
        let normas = Legislacao.filtrar(catalogo, busca: busca, esfera: esfera, tema: tema, situacao: situacao, hoje: hoje)
        let mudancas = Legislacao.proximasMudancas(catalogo, hoje: hoje)
        VStack(alignment: .leading, spacing: Medidas.espaco) {
            CampoDeGestao(rotulo: "Buscar norma ou assunto", valor: $busca, dica: "RDC 216, alergênicos, água")
            FluxoDeChips {
                Menu {
                    Picker("Esfera", selection: $esfera) {
                        ForEach(FiltroDeEsfera.allCases, id: \.self) { Text($0.rotulo).tag($0) }
                    }
                } label: { rotuloDoFiltro("Esfera", esfera.rotulo) }
                Menu {
                    Picker("Tema", selection: $tema) {
                        Text("Todos os temas").tag(String?.none)
                        ForEach(catalogo.temas, id: \.id) { Text($0.nome).tag(String?.some($0.id)) }
                    }
                } label: { rotuloDoFiltro("Tema", tema.map(catalogo.nomeDoTema) ?? "Todos os temas") }
                Menu {
                    Picker("Situação", selection: $situacao) {
                        ForEach(FiltroDeSituacao.allCases, id: \.self) { Text($0.rotulo).tag($0) }
                    }
                } label: { rotuloDoFiltro("Situação", situacao.rotulo) }
            }

            if !mudancas.isEmpty, !filtrando {
                CartaoNoite {
                    VStack(alignment: .leading, spacing: Medidas.espaco) {
                        Text("Mudança programada")
                            .font(FonteDeGestao.secao)
                            .tracking(Tipografia.apertado(22))
                            .foregroundStyle(Color.white)
                            .accessibilityAddTraits(.isHeader)
                        ForEach(mudancas) { n in
                            NavigationLink { TelaNorma(catalogo: catalogo, norma: n) } label: {
                                HStack(alignment: .firstTextBaseline, spacing: Medidas.espaco) {
                                    Text(Legislacao.dataBr(n.mudanca?.data ?? ""))
                                        .font(FonteDeGestao.mono)
                                        .foregroundStyle(cores.ambar)
                                        .accessibilityLabel("Em " + Legislacao.dataBr(n.mudanca?.data ?? ""))
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(n.sigla + (n.uf.map { " (\($0))" } ?? ""))
                                            .font(FonteDeGestao.cabecalho).foregroundStyle(Color.white)
                                        Text(n.mudanca?.texto ?? "")
                                            .font(FonteDeGestao.miudo).foregroundStyle(cores.noiteTexto)
                                            .fixedSize(horizontal: false, vertical: true)
                                    }
                                    Spacer(minLength: 0)
                                }
                                .frame(minHeight: Medidas.alvoDeToque - 12)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityHint("Abre a norma")
                        }
                    }
                }
            }

            Text(normas.count == 1 ? "1 norma" : "\(normas.count) normas")
                .font(FonteDeGestao.miudo)
                .foregroundStyle(cores.tinta3)
            if normas.isEmpty {
                EstadoVazio(titulo: "Nenhuma norma encontrada", detalhe: "Limpe a busca ou escolha outra esfera, tema ou situação.") {
                    BotaoSecundario(texto: "Limpar filtros") { busca = ""; esfera = .todas; tema = nil; situacao = .todas }
                        .padding(.top, Medidas.espacoCurto)
                }
            }
            ForEach(normas) { item in
                NavigationLink { TelaNorma(catalogo: catalogo, norma: item.norma) } label: {
                    LinhaDeNorma(norma: item.norma, situacao: item.situacao)
                }
                .buttonStyle(.plain)
            }
            TextoDeApoio(texto: catalogo.aviso)
        }
    }

    private func rotuloDoFiltro(_ rotulo: String, _ valor: String) -> some View {
        HStack(spacing: 6) {
            Text(valor).font(FonteDeGestao.botao).foregroundStyle(cores.tinta)
            Image(systemName: "chevron.down").font(.system(size: 12, weight: .semibold)).foregroundStyle(cores.tinta3)
                .accessibilityHidden(true)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: Medidas.alvoDeToque)
        .background(cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous).stroke(cores.linhaForte, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(rotulo): \(valor)")
    }

    private func carregar() {
        guard leitura == nil else { return }
        guard let url = Bundle.main.url(forResource: "legislacao", withExtension: "json") else {
            leitura = .failure(CocoaError(.fileNoSuchFile)); return
        }
        leitura = Result { try Legislacao.decodificar(Data(contentsOf: url)) }
    }
}

/// Tom do selo da situação da norma.
func tomDaNorma(_ situacao: SituacaoDaNorma) -> TomDeSelo {
    switch situacao.chave {
    case .vigente: .ok
    case .mudanca: .atencao
    case .revogada: .neutro
    }
}

private struct LinhaDeNorma: View {
    @Environment(\.cores) private var cores
    let norma: Norma
    let situacao: SituacaoDaNorma

    var body: some View {
        Cartao {
            HStack(spacing: Medidas.espacoCurto) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(norma.sigla).font(FonteDeGestao.cabecalho).foregroundStyle(cores.tinta)
                    Text(norma.titulo).font(FonteDeGestao.corpoMenor).foregroundStyle(cores.tinta2)
                        .fixedSize(horizontal: false, vertical: true)
                    FluxoDeChips(espaco: 6) {
                        Selo(texto: situacao.rotulo, tom: tomDaNorma(situacao))
                        Text((Legislacao.esferas[norma.esfera] ?? norma.esfera) + (norma.uf.map { " · \($0)" } ?? ""))
                            .font(FonteDeGestao.miudo).foregroundStyle(cores.tinta3)
                            .padding(.vertical, 4)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(cores.tinta4)
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(norma.sigla), \(situacao.rotulo). \(norma.titulo). \(norma.lugar)")
    }
}
