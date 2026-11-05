import SwiftUI
import SaniflowKit

/// Fornecedores da organização e a validade dos documentos de cada um.
///
/// Espelha `TelaFornecedores.kt`. A gestão cadastra no portal; o aplicativo
/// consulta. A lista fica guardada no aparelho, porque é no recebimento,
/// muitas vezes sem sinal, que a cozinha confere se quem entregou está com a
/// licença em dia. Quem tem documento vencido aparece primeiro.
struct TelaFornecedores: View {
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    @State private var copia: CopiaLocal<[Fornecedor]>.Copia?
    @State private var aviso: String?
    @State private var buscando = true

    private var hoje: DataCivil { DataCivil(.now) }

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Fornecedores", subtitulo: "Documentos e validade")
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if let aviso { AvisoDeGestao(texto: aviso, tom: .atencao) }
                if let copia {
                    if copia.dados.isEmpty {
                        EstadoVazio(titulo: "Nenhum fornecedor cadastrado",
                                    detalhe: "A gestão cadastra os fornecedores e os documentos no portal, em Fornecedores.")
                    } else {
                        resumo(copia.dados)
                        TextoDeApoio(texto: "Atualizada em \(copia.rotuloDaAtualizacao)")
                        ForEach(RegraDeFornecedores.ordenados(copia.dados, hoje: hoje)) { f in
                            CartaoDoFornecedor(fornecedor: f, hoje: hoje)
                        }
                    }
                } else if buscando {
                    EstadoVazio(titulo: "Carregando fornecedores", detalhe: "Buscando a lista da sua organização.")
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { await atualizar() }
        .refreshable { await atualizar() }
    }

    /// O cartão escuro: quantos estão com documento vencido ou vencendo.
    private func resumo(_ lista: [Fornecedor]) -> some View {
        let situacoes = lista.map { f in f.documentos.map { RegraDeFornecedores.situacao($0, hoje: hoje).0 }.min() }
        let vencidos = situacoes.filter { $0 == .vencido }.count
        let vencendo = situacoes.filter { $0 == .venceLogo }.count
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(lista.count == 1 ? "1 fornecedor ativo" : "\(lista.count) fornecedores ativos")
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                Text(vencidos + vencendo == 0
                     ? "Nenhum documento vencido ou vencendo nos próximos \(RegraDeFornecedores.avisoDias) dias."
                     : "\(vencidos) com documento vencido e \(vencendo) com documento vencendo em até \(RegraDeFornecedores.avisoDias) dias.")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                if vencidos > 0 { SeloNoite(texto: "Confira no recebimento") }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func atualizar() async {
        let local = CopiasDeGestao.fornecedores(escopo: banco.escopo)
        if copia == nil { copia = local.ler() }
        guard let api = ApiSaniflow.daConta(sessao) else {
            buscando = false
            if copia == nil {
                aviso = sessao.emDemonstracao
                    ? "Na demonstração não há fornecedores cadastrados."
                    : "Entre com sua conta para ver os fornecedores."
            }
            return
        }
        buscando = true
        defer { buscando = false }
        do {
            let lista = try await api.baixarFornecedores()
            if let guardada = try? local.guardar(lista) {
                copia = guardada
            } else {
                copia = CopiaLocal<[Fornecedor]>.Copia(atualizadaEm: .now, dados: lista)
            }
            aviso = nil
        } catch {
            aviso = copia == nil
                ? "Sem conexão. A lista aparece depois da primeira vez com internet."
                : "Sem conexão: mostrando a lista guardada no aparelho."
        }
    }
}

private struct CartaoDoFornecedor: View {
    @Environment(\.cores) private var cores
    let fornecedor: Fornecedor
    let hoje: DataCivil

    var body: some View {
        let pior = fornecedor.documentos.map { RegraDeFornecedores.situacao($0, hoje: hoje).0 }.min()
        Cartao(fundo: pior == .vencido ? cores.criticoFundo : nil, borda: pior == .vencido ? cores.criticoBorda : nil) {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                HStack(alignment: .top, spacing: Medidas.espaco) {
                    QuadroDeIcone(icone: "shippingbox", tom: pior == .vencido ? .critico : (pior == .venceLogo ? .atencao : .neutro))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(fornecedor.nome)
                            .font(FonteDeGestao.cabecalho)
                            .foregroundStyle(cores.tinta)
                            .fixedSize(horizontal: false, vertical: true)
                        let contato = [fornecedor.cnpjFormatado.map { "CNPJ \($0)" }, fornecedor.contato.isEmpty ? nil : fornecedor.contato]
                            .compactMap { $0 }.joined(separator: " · ")
                        if !contato.isEmpty {
                            Text(contato).font(FonteDeGestao.miudo).foregroundStyle(cores.tinta3)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        if !fornecedor.categorias.isEmpty {
                            Text(fornecedor.categorias.joined(separator: " · ")).font(FonteDeGestao.miudo).foregroundStyle(cores.tinta2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                // Nome, contato e categorias numa leitura só; cada documento segue separado.
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                if fornecedor.documentos.isEmpty {
                    TextoDeApoio(texto: "Nenhum documento cadastrado.")
                }
                ForEach(Array(fornecedor.documentos.enumerated()), id: \.offset) { _, d in
                    let estado = RegraDeFornecedores.situacao(d, hoje: hoje)
                    Regua()
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: Medidas.espacoCurto) {
                            Text([d.tipo, d.numero].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(FonteDeGestao.corpoMenor).foregroundStyle(cores.tinta)
                            Spacer(minLength: Medidas.espacoCurto)
                            Selo(texto: estado.1, tom: tom(estado.0))
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            Text([d.tipo, d.numero].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(FonteDeGestao.corpoMenor).foregroundStyle(cores.tinta)
                                .fixedSize(horizontal: false, vertical: true)
                            Selo(texto: estado.1, tom: tom(estado.0))
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityLabel([d.tipo, d.numero].filter { !$0.isEmpty }.joined(separator: ", número ") + ": \(estado.1)")
                }
            }
        }
    }

    private func tom(_ s: SituacaoDoDocumentoDoFornecedor) -> TomDeSelo {
        switch s {
        case .vencido: .critico
        case .venceLogo: .atencao
        case .valido: .ok
        case .semValidade: .neutro
        }
    }
}
