import SwiftData
import SwiftUI
import SaniflowKit

/// Cadastro e edição de equipamento: nome, faixa e turnos de medição.
///
/// Espelha `TelaEquipamento` de `TelaEquipamentos.kt`. Abre em folha, como o
/// cadastro de produto. A faixa nova vale para as próximas medições; o que já
/// foi registrado fica no histórico como foi medido.
struct TelaEquipamento: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.dismiss) private var fechar

    let equipamentoId: Id?

    @State private var carregado = false
    @State private var nome = ""
    @State private var minimo = ""
    @State private var maximo = ""
    @State private var turnos: Set<Turno> = [.manha, .tarde]
    @State private var ativo = true
    @State private var erro: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    CampoDeGestao(rotulo: "Nome", valor: $nome, dica: "Câmara fria 01", limite: 160)
                    HStack(alignment: .top, spacing: Medidas.espacoCurto) {
                        CampoDeGestao(rotulo: "Mínimo (°C)", valor: $minimo, dica: "0", teclado: .numbersAndPunctuation)
                        CampoDeGestao(rotulo: "Máximo (°C)", valor: $maximo, dica: "5", teclado: .numbersAndPunctuation)
                    }
                    Text("Turnos obrigatórios")
                        .font(FonteDeGestao.rotulo)
                        .foregroundStyle(cores.tinta2)
                        .accessibilityAddTraits(.isHeader)
                    FluxoDeChips {
                        ForEach(Turno.allCases, id: \.self) { turno in
                            ChipDeGestao(texto: turno.rotulo, escolhido: turnos.contains(turno)) {
                                if turnos.contains(turno) { turnos.remove(turno) } else { turnos.insert(turno) }
                                erro = nil
                            }
                        }
                    }
                    if equipamentoId != nil {
                        Toggle(isOn: $ativo) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Ativo").font(FonteDeGestao.cabecalho).foregroundStyle(cores.tinta)
                                Text("Inativo deixa de receber novas medições; o histórico fica.")
                                    .font(FonteDeGestao.miudo).foregroundStyle(cores.tinta3)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .tint(cores.acento)
                        .frame(minHeight: Medidas.alvoDeToque)
                    }
                    TextoDeApoio(texto: "Alterações valem para novas medições; os resultados já registrados permanecem no histórico.")
                    if let erro { AvisoDeGestao(texto: erro, tom: .critico) }
                    BotaoPrimario(texto: "Salvar equipamento", habilitado: carregado) { salvar() }
                        .padding(.top, Medidas.espacoCurto)
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            }
            .background(cores.papel2)
            .navigationTitle(equipamentoId == nil ? "Cadastrar equipamento" : "Editar equipamento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { fechar() } }
            }
        }
        .task { preparar() }
        .onChange(of: nome) { erro = nil }
        .onChange(of: minimo) { erro = nil }
        .onChange(of: maximo) { erro = nil }
    }

    private func preparar() {
        guard !carregado else { return }
        if let equipamentoId, let existente = Repositorio(contexto: contexto, sessao: sessao).equipamento(equipamentoId) {
            nome = existente.nome
            minimo = FormatoDeGestao.campo(existente.faixa.minimo)
            maximo = FormatoDeGestao.campo(existente.faixa.maximo)
            turnos = existente.turnosObrigatorios
            ativo = existente.ativo
        }
        carregado = true
    }

    private func salvar() {
        guard let unidade = sessao.unidadeAtual else {
            erro = "Escolha a unidade antes de cadastrar o equipamento."
            return
        }
        let resultado = Repositorio(contexto: contexto, sessao: sessao).salvarEquipamento(
            id: equipamentoId, unidadeId: unidade, nome: nome,
            minimo: FormatoDeGestao.numero(minimo), maximo: FormatoDeGestao.numero(maximo),
            turnos: turnos, ativo: ativo, autoria: sessao.autoria()
        )
        switch resultado {
        case .salvo: fechar()
        case .semPermissao: erro = "Só a responsável técnica ou a nutricionista cadastra equipamentos nesta unidade."
        case let .invalido(mensagem): erro = mensagem
        }
    }
}
