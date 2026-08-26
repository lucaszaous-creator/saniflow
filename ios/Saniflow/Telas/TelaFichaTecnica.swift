import SwiftData
import SwiftUI
import SaniflowKit

/// Ficha técnica com custo e rótulo.
///
/// A tabela nutricional e a declaração frontal não são campos guardados: são
/// calculadas da ficha toda vez que a tela abre. Mudou o preço de um insumo ou a
/// quantidade de um ingrediente, o custo por porção e o rótulo saem diferentes na
/// próxima abertura, sem ninguém recalcular nada à mão.
struct TelaFichaTecnica: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    let fichaId: Id

    @State private var calculada: FichaCalculada?

    private var mostraCusto: Bool { sessao.perfil.veCusto }

    var body: some View {
        VStack(spacing: 0) {
            if let calculada {
                let tabela = TabelaNutricional.de(ficha: calculada)
                let frontal = DeclaracaoFrontal.avaliar(ficha: calculada)
                let alergenicos = DeclaracaoDeAlergenicos.de(ficha: calculada)

                CabecalhoDeTela(
                    titulo: calculada.ficha.nome,
                    subtitulo: "Versão \(calculada.ficha.versao) · \(calculada.ficha.tipo ?? "")"
                ) {
                    if mostraCusto {
                        Selo(texto: calculada.custoPorPorcao.formatado(), tom: .ok)
                    }
                }

                ScrollView {
                    LazyVStack(spacing: 0) {
                        cabecalhoDaPreparacao(calculada)
                        Regua(forte: true)
                        ingredientes(calculada)
                        if mostraCusto { totais(calculada) }
                        modoDePreparo(calculada)
                        rotulo(tabela)
                        declaracaoFrontal(frontal)
                        declaracaoDeAlergenicos(alergenicos)
                    }
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .task {
            guard let unidade = sessao.unidadeAtual else { return }
            calculada = Repositorio(contexto: contexto).fichaCalculada(fichaId, unidadeId: unidade)
        }
    }

    @ViewBuilder
    private func cabecalhoDaPreparacao(_ ficha: FichaCalculada) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: Medidas.espacoLongo) {
                CampoDeLeitura(rotulo: "Porções", valor: "\(ficha.ficha.porcoes)", mono: true)
                CampoDeLeitura(rotulo: "Rendimento", valor: ficha.ficha.rendimento.formatada(), mono: true)
                if let tempo = ficha.ficha.tempoDePreparoEmMinutos {
                    CampoDeLeitura(rotulo: "Preparo", valor: "\(tempo)min", mono: true)
                }
            }
            HStack(spacing: Medidas.espacoLongo) {
                CampoDeLeitura(rotulo: "Porção", valor: ficha.ficha.pesoDaPorcao.formatada(), mono: true)
                CampoDeLeitura(
                    rotulo: "Fator de correção",
                    valor: String(format: "%.2f", ficha.fatorDeCorrecaoMedio)
                        .replacingOccurrences(of: ".", with: ","),
                    mono: true
                )
                if let validade = ficha.ficha.validadeEmDias {
                    CampoDeLeitura(rotulo: "Validade", valor: "\(validade) dias", mono: true)
                }
            }
        }
        .padding(.horizontal, Medidas.margem)
    }

    @ViewBuilder
    private func ingredientes(_ ficha: FichaCalculada) -> some View {
        HStack { RotuloMono("Ingredientes da preparação"); Spacer() }
            .padding(.horizontal, Medidas.margem)
            .padding(.vertical, Medidas.espaco)

        ForEach(ficha.linhas) { linha in
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(linha.ingrediente.nome)
                        .font(Tipografia.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)

                    Text(detalheDo(linha))
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)

                    if linha.insumoAusente {
                        Text("Insumo removido do cadastro — o custo desta linha não entra no total")
                            .font(Tipografia.monoMiudo)
                            .foregroundStyle(cores.critico)
                    }
                }
                Spacer()
                if mostraCusto {
                    Text(linha.custo.formatado())
                        .font(Tipografia.mono)
                        .foregroundStyle(cores.tinta)
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.vertical, 10)
            Regua()
        }
    }

    private func detalheDo(_ linha: FichaCalculada.LinhaDeIngrediente) -> String {
        var partes = [linha.ingrediente.quantidadeBruta.formatada()]
        if linha.ingrediente.fatorDeCorrecao > 1 {
            let fator = String(format: "%.2f", linha.ingrediente.fatorDeCorrecao)
                .replacingOccurrences(of: ".", with: ",")
            partes[0] += " bruto · FC \(fator)"
        }
        if let insumo = linha.insumo { partes.append(insumo.preco.rotulo) }
        return partes.joined(separator: " · ")
    }

    @ViewBuilder
    private func totais(_ ficha: FichaCalculada) -> some View {
        VStack(spacing: 0) {
            linhaDeTotal("Custo total", ficha.custoTotal.formatado())
            linhaDeTotal("Custo por porção", ficha.custoPorPorcao.formatado(), destaque: true)
            linhaDeTotal("Preço sugerido", ficha.precoSugerido().formatado())

            Text("Preço sugerido por índice de custo de 30%. O preço de venda é decisão comercial da operação.")
                .font(Tipografia.monoMiudo)
                .foregroundStyle(cores.tinta3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 4)
        }
        .padding(Medidas.margem)

        Regua(forte: true)
    }

    @ViewBuilder
    private func linhaDeTotal(_ rotulo: String, _ valor: String, destaque: Bool = false) -> some View {
        HStack {
            Text(rotulo)
                .font(Tipografia.corpoMenor)
                .foregroundStyle(destaque ? cores.tinta : cores.tinta2)
            Spacer()
            Text(valor)
                .font(Tipografia.mono)
                .foregroundStyle(destaque ? cores.acento : cores.tinta)
        }
        .padding(.vertical, 6)
    }

    @ViewBuilder
    private func modoDePreparo(_ ficha: FichaCalculada) -> some View {
        if !ficha.ficha.modoDePreparo.isEmpty {
            HStack { RotuloMono("Modo de preparo"); Spacer() }
                .padding(.horizontal, Medidas.margem)
                .padding(.vertical, Medidas.espaco)

            ForEach(ficha.ficha.modoDePreparo) { passo in
                HStack(alignment: .top, spacing: Medidas.espacoCurto) {
                    Text("\(passo.ordem).")
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(passo.descricao)
                            .font(Tipografia.corpoMenor)
                            .foregroundStyle(cores.tinta2)
                        if passo.pontoCritico {
                            Text("Ponto crítico de controle")
                                .font(Tipografia.monoMiudo)
                                .foregroundStyle(cores.atencao)
                        }
                    }
                    Spacer()
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.vertical, 8)
            }
            Regua(forte: true)
        }
    }

    @ViewBuilder
    private func rotulo(_ tabela: TabelaNutricional) -> some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Informação nutricional")
            Text(tabela.cabecalhoDasPorcoes).font(Tipografia.miudo).foregroundStyle(cores.tinta2)
            Text(tabela.cabecalhoDaPorcao).font(Tipografia.miudo).foregroundStyle(cores.tinta2)

            HStack {
                Spacer().frame(maxWidth: .infinity)
                Text("100 g").font(Tipografia.monoMiudo).foregroundStyle(cores.tinta3)
                    .frame(width: 60, alignment: .trailing)
                Text("Porção").font(Tipografia.monoMiudo).foregroundStyle(cores.tinta3)
                    .frame(width: 60, alignment: .trailing)
                Text("%VD*").font(Tipografia.monoMiudo).foregroundStyle(cores.tinta3)
                    .frame(width: 44, alignment: .trailing)
            }
            .padding(.top, 4)

            Regua()

            ForEach(tabela.linhas) { linha in
                HStack {
                    Text((linha.recuada ? "   " : "") + linha.nutriente)
                        .font(linha.destaque ? Tipografia.corpoMenor.weight(.semibold) : Tipografia.corpoMenor)
                        .foregroundStyle(linha.recuada ? cores.tinta2 : cores.tinta)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(linha.textoPor100).font(Tipografia.monoMiudo).foregroundStyle(cores.tinta2)
                        .frame(width: 60, alignment: .trailing)
                    Text(linha.textoPorPorcao).font(Tipografia.monoMiudo).foregroundStyle(cores.tinta)
                        .frame(width: 60, alignment: .trailing)
                    Text(linha.textoPercentual).font(Tipografia.monoMiudo).foregroundStyle(cores.tinta3)
                        .frame(width: 44, alignment: .trailing)
                }
                .padding(.vertical, 5)
            }

            Text(tabela.notaDeRodape).font(Tipografia.monoMiudo).foregroundStyle(cores.tinta3)
            Text("Valores diários: \(tabela.valoresDiarios.versao)")
                .font(Tipografia.monoMiudo)
                .foregroundStyle(cores.tinta3)
        }
        .padding(Medidas.margem)
    }

    @ViewBuilder
    private func declaracaoFrontal(_ resultado: DeclaracaoFrontal.Resultado) -> some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Declaração frontal")
            Text(resultado.resumo).font(Tipografia.miudo).foregroundStyle(cores.tinta2)

            if resultado.temSelo {
                ForEach(resultado.selos, id: \.self) { selo in
                    Text(selo.texto)
                        .font(Tipografia.botao.weight(.bold))
                        .foregroundStyle(cores.papel)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(cores.tinta, in: RoundedRectangle(cornerRadius: Medidas.raio1))
                }
            } else {
                Text("Nenhum nutriente atinge o limiar da RDC 429/2020 nesta preparação.")
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta3)
            }

            if !resultado.quaseNoLimite.isEmpty {
                Text(
                    "Perto do limiar: "
                        + resultado.quaseNoLimite.map { $0.texto.lowercased() }.joined(separator: ", ")
                        + ". Uma alteração pequena na receita coloca o selo na embalagem."
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.atencao)
            }
        }
        .padding(Medidas.margem)
    }

    @ViewBuilder
    private func declaracaoDeAlergenicos(_ resultado: DeclaracaoDeAlergenicos.Resultado) -> some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Alergênicos")
            ForEach(resultado.linhas, id: \.self) { linha in
                Text(linha)
                    .font(Tipografia.mono)
                    .foregroundStyle(cores.tinta)
            }
            Text(
                "Declaração montada a partir dos insumos, conforme a RDC 26/2015. "
                    + "A conferência final é do responsável técnico."
            )
            .font(Tipografia.monoMiudo)
            .foregroundStyle(cores.tinta3)
        }
        .padding(Medidas.margem)
        .padding(.bottom, Medidas.espacoLongo)
    }
}
