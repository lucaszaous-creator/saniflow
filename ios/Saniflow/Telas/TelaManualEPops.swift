import SwiftData
import SwiftUI
import SaniflowKit

/// Manual de Boas Práticas e os 4 POPs da unidade ativa, só leitura.
///
/// Espelha `TelaManualEPops.kt`. Montado no aparelho pelo mesmo gerador do
/// portal e do Android (`ManualDeBoasPraticas`, com
/// `site/portal/dados/boas-praticas.json`), com o cadastro guardado localmente
/// (unidade, equipamentos, fichas, insumos, documentos) e a última lista de
/// fornecedores: funciona sem rede. O texto livre da RT, a validação e a
/// assinatura ficam no portal, que guarda cada PDF assinado em Documentos.
/// Só a gestão (RT e nutricionista) abre: `EntradasDeGestao`.
struct TelaManualEPops: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    @State private var manual: ManualDeBoasPraticas?
    @State private var fornecedoresEm: String?
    @State private var falha: String?
    @State private var carregou = false
    @State private var abertos: Set<String> = []

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Manual e POPs", subtitulo: manual?.unidade.nome ?? "Unidade ativa") {
                if manual != nil { Selo(texto: "Pendente de validação", tom: .atencao) }
            }
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if sessao.unidadeAtual == nil {
                    EstadoVazio(titulo: "Escolha uma unidade",
                                detalhe: "O manual e os POPs são montados para a unidade ativa. Escolha a unidade no Início.")
                } else if let falha {
                    EstadoVazio(titulo: "Manual indisponível", detalhe: falha)
                } else if let manual {
                    conteudo(manual)
                } else if !carregou {
                    EstadoVazio(titulo: "Montando o manual", detalhe: "Lendo o cadastro desta unidade.")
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
    private func conteudo(_ manual: ManualDeBoasPraticas) -> some View {
        resumo(manual)
        if !manual.pendencias.isEmpty {
            SecaoDeGestao(titulo: "O que falta preencher",
                          detalhe: "Corrija no cadastro e o texto se atualiza. Os campos de texto da RT ficam no portal.")
            ForEach(Array(manual.pendencias.enumerated()), id: \.offset) { _, p in
                CartaoDePendenciaDoDocumento(dado: p.tipo == "dado", texto: p.texto,
                                             rotuloDaConferencia: "Para a responsável técnica completar ou conferir")
            }
        }
        SecaoDeGestao(titulo: "Documentos", detalhe: "Toque no documento para ler o texto.")
        ForEach(manual.documentos) { documento in
            CartaoDoDocumentoDoManual(documento: documento, aberto: abertos.contains(documento.id)) {
                withAnimation(.easeOut(duration: 0.15)) {
                    if abertos.contains(documento.id) { abertos.remove(documento.id) } else { abertos.insert(documento.id) }
                }
            }
        }
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            ForEach(Array(manual.avisos.enumerated()), id: \.offset) { _, aviso in TextoDeApoio(texto: aviso) }
        }
        .padding(.top, Medidas.espacoCurto)
    }

    /// O cartão escuro: o que é o pacote, as normas do dia e de quando é a lista de fornecedores.
    private func resumo(_ manual: ManualDeBoasPraticas) -> some View {
        let normas = manual.normas.map(\.texto).joined(separator: "; ")
        let fornecedores = fornecedoresEm.map { "Fornecedores da lista guardada em \($0)." }
            ?? "Sem lista de fornecedores no aparelho: abra Fornecedores com sinal para trazer a lista."
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text("Manual de Boas Práticas e \(manual.pops.count) POPs obrigatórios")
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Proposta montada com o cadastro desta unidade. A responsável técnica completa os campos de texto, confere no local, valida e assina pelo portal; cada PDF assinado fica em Documentos.")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Normas aplicadas: \(normas).")
                    .font(FonteDeGestao.miudo)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                Text(fornecedores)
                    .font(FonteDeGestao.miudo)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func carregar() {
        defer { carregou = true }
        guard let unidade = sessao.unidadeAtual else { manual = nil; return }
        do {
            let catalogo = try CatalogosEmpacotados.boasPraticas()
            let copia = CopiasDeGestao.fornecedores(escopo: banco.escopo).ler()
            fornecedoresEm = copia?.rotuloDaAtualizacao
            let responsavel = EntradaBoasPraticas.Responsavel(nome: sessao.nome, registro: sessao.registroProfissional)
            manual = Repositorio(contexto: contexto, sessao: sessao).manualDeBoasPraticas(
                daUnidade: unidade, nome: sessao.nomeDaUnidadeAtual, catalogo: catalogo,
                fornecedores: copia?.dados ?? [], responsavel: responsavel)
            falha = nil
        } catch {
            manual = nil
            falha = "Não foi possível montar o manual com os dados deste aparelho. Atualize o aplicativo e tente de novo."
        }
    }
}

/// Um documento do pacote (o manual ou um POP): título, base legal e, aberto, o texto.
private struct CartaoDoDocumentoDoManual: View {
    @Environment(\.cores) private var cores
    let documento: ManualDeBoasPraticas.Documento
    let aberto: Bool
    let aoTocar: () -> Void

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                cabecalho
                if aberto {
                    ForEach(documento.secoes.filter(temConteudo)) { secao in
                        DetalheDeGestao(rotulo: secao.titulo, valor: linhas(secao).joined(separator: "\n"))
                    }
                }
            }
        }
    }

    private var faltam: Int { documento.camposDaRtFaltando }

    private var cabecalho: some View {
        Button(action: aoTocar) {
            HStack(alignment: .center, spacing: Medidas.espaco) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(documento.titulo)
                        .font(FonteDeGestao.cabecalho)
                        .foregroundStyle(cores.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(documento.base)
                        .font(FonteDeGestao.miudo)
                        .foregroundStyle(cores.tinta3)
                        .fixedSize(horizontal: false, vertical: true)
                    if faltam > 0 {
                        Selo(texto: faltam == 1 ? "1 campo da RT" : "\(faltam) campos da RT",
                             descricao: faltam == 1 ? "1 campo a completar pela responsável técnica"
                                                    : "\(faltam) campos a completar pela responsável técnica")
                            .padding(.top, 2)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: aberto ? "chevron.up" : "chevron.down")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(cores.tinta4)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: Medidas.alvoDeToque - 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(aberto ? "aberto" : "fechado")
        .accessibilityHint(aberto ? "Fecha o texto do documento" : "Mostra o texto do documento")
    }

    private func temConteudo(_ s: ManualDeBoasPraticas.Secao) -> Bool {
        !s.paragrafos.isEmpty || s.tabela != nil || !s.complementos.isEmpty
    }

    /// Parágrafos (numerados no passo a passo), a tabela em linhas "coluna: valor"
    /// e os campos da RT, como no Android.
    private func linhas(_ s: ManualDeBoasPraticas.Secao) -> [String] {
        var saida: [String] = []
        for (i, p) in s.paragrafos.enumerated() { saida.append(s.numerada ? "\(i + 1). \(p)" : p) }
        if let t = s.tabela {
            if t.linhas.isEmpty, !t.vazio.isEmpty { saida.append(t.vazio) }
            for linha in t.linhas {
                saida.append(zip(t.colunas, linha).map { "\($0): \($1)" }.joined(separator: " · "))
            }
        }
        for c in s.complementos {
            saida.append("\(c.rotulo): \(c.valor ?? "a preencher pela responsável técnica, no portal.")")
        }
        return saida
    }
}
