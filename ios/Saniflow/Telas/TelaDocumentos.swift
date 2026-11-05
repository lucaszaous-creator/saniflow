import SwiftData
import SwiftUI
import SaniflowKit

/// Documentos da unidade.
///
/// POP, manual de boas práticas, laudo de água, controle de pragas, alvará. É o
/// achado mais barato que um fiscal encontra: não exige medir nada, não exige
/// testemunha, e derruba a unidade sozinho.
///
/// A tela abre pelo que está vencendo, não pelo alfabeto. Quem entra aqui quer
/// saber o que precisa renovar — para encontrar um documento específico existe a
/// busca do painel.
struct TelaDocumentos: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var documentos: [DocumentoNaLista] = []
    @State private var dossie: DossieDeInspecao?
    @State private var gerando = false
    @State private var abrindoDocumento: String?
    @State private var arquivoAberto: ArquivoParaPrevia?
    @State private var erroDoArquivo: String?

    /// Seis meses: o período que a fiscalização costuma pedir.
    private static let mesesDoDossie = 6

    private var pendentes: Int { documentos.filter(\.situacao.exigeAcao).count }
    private var vencidos: Int { documentos.filter { $0.situacao == .vencido }.count }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Documentos",
                subtitulo: "POP, laudos e alvará, com controle de vencimento"
            ) {
                if pendentes > 0 {
                    Selo(texto: "\(pendentes) a renovar", tom: vencidos > 0 ? .critico : .atencao)
                }
            }

            ScrollView {
                LazyVStack(spacing: 0) {
                    HStack(spacing: Medidas.espacoCurto) {
                        CartaoDeMetrica(rotulo: "Vigentes", valor: "\(documentos.count)")
                        CartaoDeMetrica(
                            rotulo: "Vencidos", valor: "\(vencidos)",
                            corDoValor: vencidos > 0 ? cores.critico : nil
                        )
                        CartaoDeMetrica(
                            rotulo: "Renovar", valor: "\(max(0, pendentes - vencidos))",
                            corDoValor: pendentes > vencidos ? cores.atencao : nil
                        )
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espaco)

                    Regua(forte: true)

                    if documentos.isEmpty {
                        EstadoVazio(
                            titulo: "Nenhum documento nesta unidade",
                            detalhe: "Os documentos chegam pela sincronização. "
                                + "Enquanto não houver nenhum, o dossiê sai com a lacuna declarada."
                        )
                    } else {
                        HStack {
                            RotuloMono("Pasta da unidade")
                            Spacer()
                        }
                        .padding(.horizontal, Medidas.margem)
                        .padding(.vertical, Medidas.espaco)

                        ForEach(documentos) { linha in
                            Button { Task { await abrir(linha.documento.id) } } label: {
                                LinhaDeDocumento(linha: linha)
                            }
                            .buttonStyle(.plain)
                            .disabled(abrindoDocumento != nil)
                            Regua()
                        }
                    }

                    blocoDoDossie
                }
                .larguraDeLeitura()
            }
        }
        .background(cores.papel)
        .navigationBarHidden(true)
        .task { carregar() }
        .refreshable { carregar() }
        .sheet(item: $arquivoAberto) { arquivo in PreviaDeDocumento(url: arquivo.url) }
        .alert("Abrir documento", isPresented: Binding(get: { erroDoArquivo != nil }, set: { if !$0 { erroDoArquivo = nil } })) {
            Button("Entendi", role: .cancel) { erroDoArquivo = nil }
        } message: { Text(erroDoArquivo ?? "") }
    }

    /// O dossiê exportável.
    ///
    /// Mostra a contagem por seção e, principalmente, as lacunas. Um dossiê com
    /// lacuna é pior que um dossiê curto — a lacuna aparece na inspeção de
    /// qualquer jeito, e é melhor descobrir aqui.
    private var blocoDoDossie: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Dossiê de inspeção")
            Text(
                "Reúne os últimos seis meses de registro da unidade: etiquetas, baixas, "
                    + "temperaturas, visitas e documentos vigentes."
            )
            .font(Tipografia.corpoMenor)
            .foregroundStyle(cores.tinta3)

            BotaoPrimario(
                texto: gerando ? "Reunindo registros…" : "Gerar dossiê da unidade",
                habilitado: !gerando
            ) { gerarDossie() }
            .padding(.top, Medidas.espacoCurto)

            if let dossie {
                Text(dossie.titulo)
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                    .lineLimit(3)
                    .padding(.top, Medidas.espacoLongo)

                Text("\(dossie.totalDeRegistros) registros")
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta3)

                ForEach(dossie.secoes) { secao in
                    HStack(alignment: .center, spacing: Medidas.espaco) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(secao.nome)
                                .font(Tipografia.corpo)
                                .foregroundStyle(cores.tinta)
                                .lineLimit(2)
                            if let observacao = secao.observacao {
                                Text(observacao)
                                    .font(Tipografia.monoMiudo)
                                    .foregroundStyle(cores.tinta3)
                                    .lineLimit(2)
                            }
                        }
                        Spacer(minLength: 0)
                        Selo(texto: "\(secao.quantidade)", tom: secao.quantidade == 0 ? .atencao : .neutro)
                    }
                    .padding(.vertical, 6)
                }

                if !dossie.lacunas.isEmpty {
                    Text(
                        "Sem registro no período: \(dossie.lacunas.joined(separator: ", ").lowercased()). "
                            + "A lacuna vai declarada na capa do documento."
                    )
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.atencao)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Medidas.margem)
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        documentos = Repositorio(contexto: contexto).pastaDeDocumentos(daUnidade: unidade)
    }

    @MainActor
    private func abrir(_ id: Id) async {
        guard abrindoDocumento == nil else { return }
        abrindoDocumento = id.valor
        defer { abrindoDocumento = nil }
        do {
            let arquivos = ArquivosDeDocumentos(repositorio: Repositorio(contexto: contexto), sessao: sessao)
            arquivoAberto = ArquivoParaPrevia(url: try await arquivos.obter(id))
        } catch { erroDoArquivo = error.localizedDescription }
    }

    private func gerarDossie() {
        guard !gerando, let unidade = sessao.unidadeAtual else { return }
        gerando = true
        let calendario = Calendar.brasileiro
        let hoje = Date.now
        let inicio = calendario.date(byAdding: .month, value: -Self.mesesDoDossie, to: hoje) ?? hoje

        dossie = Repositorio(contexto: contexto).dossie(
            daUnidade: unidade,
            nome: sessao.nomeDaUnidadeAtual,
            de: inicio,
            ate: hoje,
            geradoPor: sessao.nome.isEmpty ? "Equipe" : sessao.nome
        )
        gerando = false
    }
}

private struct LinhaDeDocumento: View {
    @Environment(\.cores) private var cores
    let linha: DocumentoNaLista

    var body: some View {
        LinhaDeLista(
            titulo: linha.documento.titulo,
            detalhe: detalhe,
            marcador: marcador
        ) {
            Selo(texto: linha.rotuloDePrazo(), tom: tom)
        }
    }

    private var detalhe: String {
        let versao = linha.versoesAnteriores > 0 ? " · \(linha.versoesAnteriores + 1)ª versão" : ""
        return linha.documento.tipo.rotulo + versao
    }

    private var marcador: Color {
        switch linha.situacao {
        case .vencido: cores.critico
        case .venceEm30Dias: cores.atencao
        case .venceEm90Dias: cores.info
        case .vigente, .semValidade: cores.ok
        }
    }

    private var tom: TomDeSelo {
        switch linha.situacao {
        case .vencido: .critico
        case .venceEm30Dias: .atencao
        case .venceEm90Dias: .info
        case .vigente, .semValidade: .neutro
        }
    }
}
