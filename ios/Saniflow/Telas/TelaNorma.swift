import SwiftUI
import SaniflowKit

/// Uma norma do catálogo de legislação: o que diz, para quem vale, o que exige
/// na prática, onde o Bopra ajuda e o link do texto oficial.
///
/// Espelha `DetalheDaNorma` de `TelaLegislacao.kt`; no iOS abre empilhada sobre
/// a lista, e o voltar do cabeçalho retorna a ela.
struct TelaNorma: View {
    @Environment(\.cores) private var cores
    let catalogo: CatalogoDeLegislacao
    let norma: Norma

    var body: some View {
        let situacao = Legislacao.situacaoEm(norma, hoje: DataCivil(.now))
        let modulos = norma.modulos.compactMap { Legislacao.modulos[$0] }
        ScrollView {
            CabecalhoDeGestao(titulo: norma.sigla, subtitulo: norma.lugar)
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                Text(norma.titulo)
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(cores.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                Selo(texto: situacao.rotulo, tom: tomDaNorma(situacao), descricao: "Situação: \(situacao.rotulo)")
                if situacao.chave == .mudanca, let mudanca = norma.mudanca {
                    AvisoDeGestao(texto: "\(Legislacao.dataBr(mudanca.data)): \(mudanca.texto)", tom: .atencao)
                }
                Text(norma.resumo)
                    .font(FonteDeGestao.corpo)
                    .foregroundStyle(cores.tinta2)
                    .fixedSize(horizontal: false, vertical: true)

                Cartao {
                    VStack(alignment: .leading, spacing: Medidas.espaco) {
                        DetalheDeGestao(rotulo: "Para quem", valor: norma.paraQuem)
                        if !norma.alteradaPor.isEmpty { DetalheDeGestao(rotulo: "Alterada por", valor: norma.alteradaPor.joined(separator: ", ")) }
                        if let substituida = norma.substituidaPor { DetalheDeGestao(rotulo: "Substituída por", valor: substituida) }
                        if let revogada = norma.revogadaPor { DetalheDeGestao(rotulo: "Revogada por", valor: revogada) }
                    }
                }

                SecaoDeGestao(titulo: "O que exige na prática")
                Cartao {
                    VStack(alignment: .leading, spacing: Medidas.espaco) {
                        ForEach(Array(norma.pontosChave.enumerated()), id: \.offset) { _, ponto in
                            HStack(alignment: .firstTextBaseline, spacing: Medidas.espacoCurto) {
                                Circle().fill(cores.acento).frame(width: 6, height: 6).accessibilityHidden(true)
                                Text(ponto.texto + (ponto.referencia.map { " (\($0))" } ?? ""))
                                    .font(FonteDeGestao.corpo)
                                    .foregroundStyle(cores.tinta)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                }

                if !modulos.isEmpty {
                    SecaoDeGestao(titulo: "Onde o Bopra ajuda")
                    Text(modulos.joined(separator: " · "))
                        .font(FonteDeGestao.corpo)
                        .foregroundStyle(cores.tinta2)
                        .accessibilityLabel(modulos.joined(separator: ", "))
                }
                if let conferir = norma.conferir { AvisoDeGestao(texto: "A conferir: \(conferir)") }
                if let observacao = norma.observacao { TextoDeApoio(texto: observacao) }

                SecaoDeGestao(titulo: "Texto oficial")
                ForEach(norma.fontes, id: \.url) { fonte in
                    if let url = URL(string: fonte.url), url.scheme == "https" {
                        Link(destination: url) {
                            HStack(spacing: Medidas.espacoCurto) {
                                Text(fonte.rotulo)
                                    .font(FonteDeGestao.cabecalho)
                                    .foregroundStyle(cores.acento)
                                    .multilineTextAlignment(.leading)
                                    .fixedSize(horizontal: false, vertical: true)
                                Spacer(minLength: 0)
                                Image(systemName: "arrow.up.right.square")
                                    .foregroundStyle(cores.acento)
                                    .accessibilityHidden(true)
                            }
                            .frame(minHeight: Medidas.alvoDeToque)
                            .contentShape(Rectangle())
                        }
                        .accessibilityHint("Abre no navegador")
                    }
                }
                TextoDeApoio(texto: "Situação conferida em \(Legislacao.dataBr(norma.conferidaEm)). \(catalogo.aviso)")
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
    }
}
