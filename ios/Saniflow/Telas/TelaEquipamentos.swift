import SwiftData
import SwiftUI
import SaniflowKit

/// Equipamentos da unidade: geladeiras, freezers, câmaras e balcões.
///
/// Espelha `TelaEquipamentos.kt`. Tocar num equipamento abre a manutenção,
/// os chamados e a calibração dele (G9); a gestão cadastra e edita a faixa e os
/// turnos de medição. O cartão escuro resume o que a manutenção já pede —
/// lido da última cópia guardada, para aparecer também sem sinal.
struct TelaEquipamentos: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    @State private var equipamentos: [Equipamento] = []
    @State private var pendencias: [PendenciaDeManutencao] = []
    @State private var editando: EdicaoDeEquipamento?

    private var gestao: Bool { sessao.perfil.veCusto }

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Equipamentos", subtitulo: sessao.nomeDaUnidadeAtual)
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if gestao {
                    BotaoPrimario(texto: "Cadastrar equipamento", icone: "plus") {
                        editando = EdicaoDeEquipamento(id: nil)
                    }
                }

                if !equipamentos.isEmpty { resumo }

                if equipamentos.isEmpty {
                    EstadoVazio(titulo: "Nenhum equipamento",
                                detalhe: "Cadastre geladeiras, freezers e câmaras para registrar temperaturas.")
                } else {
                    ForEach(equipamentos) { equipamento in
                        NavigationLink {
                            TelaManutencao(equipamentoId: equipamento.id)
                        } label: {
                            CartaoDoEquipamento(equipamento: equipamento,
                                                pendencias: pendencias.filter { $0.equipamentoId == equipamento.id.valor })
                        }
                        .buttonStyle(.plain)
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
        .sheet(item: $editando, onDismiss: carregar) { edicao in
            TelaEquipamento(equipamentoId: edicao.id)
        }
    }

    /// O cartão escuro da tela: quantos medem e o que a manutenção pede.
    private var resumo: some View {
        CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text("\(equipamentos.filter(\.ativo).count) de \(equipamentos.count) em medição")
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                    .fixedSize(horizontal: false, vertical: true)
                Text(pendencias.isEmpty
                     ? "Nenhuma pendência de manutenção na última atualização."
                     : "\(pendencias.count) \(pendencias.count == 1 ? "pendência" : "pendências") de manutenção: \(pendencias[0].titulo).")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                if pendencias.contains(where: \.critica) { SeloNoite(texto: "Pede ação agora") }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { equipamentos = []; return }
        equipamentos = Repositorio(contexto: contexto, sessao: sessao).equipamentosDaGestao(daUnidade: unidade)
        let copia = CopiasDeGestao.manutencao(escopo: banco.escopo)
        pendencias = copia.ler()?.dados.pendencias(daUnidade: unidade.valor, hoje: DataCivil(.now)) ?? []
    }
}

/// Item da folha de cadastro: `nil` cria.
struct EdicaoDeEquipamento: Identifiable, Hashable {
    let id: Id?
}

/// Cartão do equipamento: nome, faixa, turnos e o estado.
private struct CartaoDoEquipamento: View {
    @Environment(\.cores) private var cores
    let equipamento: Equipamento
    let pendencias: [PendenciaDeManutencao]

    var body: some View {
        Cartao {
            HStack(alignment: .top, spacing: Medidas.espaco) {
                QuadroDeIcone(icone: "thermometer.medium", tom: pendencias.contains(where: \.critica) ? .critico : .neutro)
                VStack(alignment: .leading, spacing: 4) {
                    Text(equipamento.nome)
                        .font(FonteDeGestao.cabecalho)
                        .foregroundStyle(cores.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(equipamento.faixa.rotulo)
                        .font(FonteDeGestao.mono)
                        .foregroundStyle(cores.tinta2)
                    Text(Turno.allCases.filter(equipamento.turnosObrigatorios.contains).map(\.rotulo).joined(separator: ", "))
                        .font(FonteDeGestao.miudo)
                        .foregroundStyle(cores.tinta3)
                        .accessibilityLabel("Medição: " + Turno.allCases.filter(equipamento.turnosObrigatorios.contains)
                            .map { $0.rotulo.lowercased() }.joined(separator: ", "))
                    FluxoDeChips(espaco: 6) {
                        Selo(texto: equipamento.ativo ? "ativo" : "inativo", tom: equipamento.ativo ? .ok : .neutro,
                             descricao: equipamento.ativo ? "em medição" : "inativo, sem novas medições")
                        if let primeira = pendencias.first {
                            Selo(texto: pendencias.count == 1 ? "1 pendência" : "\(pendencias.count) pendências",
                                 tom: primeira.critica ? .critico : .atencao)
                        }
                    }
                    .padding(.top, 2)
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
        .accessibilityHint("Abre manutenção, chamados e calibração")
    }
}
