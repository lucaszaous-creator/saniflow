import SwiftData
import SwiftUI
import SaniflowKit

/// Relatório de perdas.
///
/// O site diz "a perda por vencimento praticamente parou". Promessa desse tamanho
/// precisa de número, e o número precisa vir do registro, não da memória de quem
/// conta a história.
///
/// O custo aparece só onde existe ficha técnica. O que não tem ficha é contado em
/// lotes e declarado como tal — inventar um custo médio aqui daria à consultoria
/// um número bonito para mostrar e nenhuma defesa quando alguém perguntasse de
/// onde ele veio.
struct TelaPerdas: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var relatorio: RelatorioDePerdas?

    /// Trinta dias: o período que a reunião mensal da consultoria discute.
    private static let diasDoPeriodo = 30

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Relatório de perdas",
                subtitulo: relatorio.map { "Período de \($0.periodo)" } ?? "Últimos 30 dias"
            ) {
                if let relatorio {
                    Selo(texto: relatorio.indiceFormatado, tom: Self.tom(relatorio))
                }
            }

            if let relatorio {
                conteudo(relatorio)
            } else {
                EstadoVazio(
                    titulo: "Carregando",
                    detalhe: "Somando as baixas registradas no período."
                )
                Spacer()
            }
        }
        .background(cores.papel)
        .navigationBarHidden(true)
        .task { carregar() }
        .refreshable { carregar() }
    }

    @ViewBuilder
    private func conteudo(_ dados: RelatorioDePerdas) -> some View {
        ScrollView {
            VStack(spacing: 0) {
                HStack(spacing: Medidas.espacoCurto) {
                    CartaoDeMetrica(rotulo: "Baixados", valor: "\(dados.lotesBaixados)")
                    CartaoDeMetrica(
                        rotulo: "Perdidos", valor: "\(dados.lotesPerdidos)",
                        corDoValor: dados.lotesPerdidos > 0 ? cores.atencao : nil
                    )
                    CartaoDeMetrica(
                        rotulo: "Descarte", valor: dados.indiceFormatado,
                        corDoValor: corDoIndice(dados)
                    )
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.vertical, Medidas.espaco)

                Regua(forte: true)

                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    RotuloMono("Custo estimado")
                    HStack(spacing: Medidas.espacoLongo) {
                        CampoDeLeitura(
                            rotulo: "Perda no período",
                            valor: dados.custoPerdido.formatado(),
                            mono: true,
                            corDoValor: dados.custoPerdido.centavos > 0 ? cores.critico : nil
                        )
                        CampoDeLeitura(
                            rotulo: "Sem ficha técnica",
                            valor: "\(dados.custoSemFicha) lotes",
                            mono: true
                        )
                    }
                    Text(
                        dados.custoSemFicha > 0
                            ? "\(dados.custoSemFicha) lotes perdidos não têm ficha técnica e ficam fora do "
                                + "custo. O valor acima é piso, não total."
                            : "Todos os lotes perdidos no período têm ficha técnica: o custo acima é o total."
                    )
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta3)
                    .lineLimit(3)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(Medidas.margem)

                Regua(forte: true)

                VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                    RotuloMono("Como este número é feito")
                    Text(
                        "Conta os lotes manipulados no período que receberam baixa, e chama de perda "
                            + "os que foram baixados por vencimento, avaria ou sobra — devolução e "
                            + "transferência não entram. A perda pertence ao mês em que o alimento foi "
                            + "produzido, e não ao mês em que foi descartado."
                    )
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(Medidas.margem)
            }
            .larguraDeLeitura()
        }
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        let hoje = Date.now
        let inicio = Calendar.brasileiro.date(byAdding: .day, value: -Self.diasDoPeriodo, to: hoje) ?? hoje
        relatorio = Repositorio(contexto: contexto)
            .relatorioDePerdas(daUnidade: unidade, de: inicio, ate: hoje)
    }

    private func corDoIndice(_ dados: RelatorioDePerdas) -> Color? {
        switch Self.tom(dados) {
        case .critico: cores.critico
        case .atencao: cores.atencao
        case .ok: cores.ok
        default: nil
        }
    }

    /// Cinco por cento é o limiar que a literatura de UAN trata como aceitável
    /// para sobra suja; acima de dez, a operação tem um problema de
    /// dimensionamento e não de esquecimento.
    private static func tom(_ relatorio: RelatorioDePerdas) -> TomDeSelo {
        if relatorio.lotesBaixados == 0 { return .neutro }
        if relatorio.indiceDeDescarte >= 0.10 { return .critico }
        if relatorio.indiceDeDescarte >= 0.05 { return .atencao }
        return .ok
    }
}
