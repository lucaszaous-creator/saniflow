import Foundation
import SwiftData
import SaniflowKit

/// Dados de demonstração das telas de gestão.
///
/// Equipamentos, lotes, fichas e insumos da demonstração já vêm de `Semente`;
/// aqui entra o que no aparelho real chega pela rede e fica guardado como
/// cópia (`CopiaLocal`): a manutenção dos equipamentos, os fornecedores, o
/// mural (visto pela gestão, como a Ana da demonstração) e a situação dos
/// treinamentos. O Plano APPCC e o Manual de Boas Práticas saem do cadastro
/// que `Semente` já planta (unidade em São Paulo, fichas, equipamentos,
/// produtos e laudos) e dos fornecedores daqui. Sem
/// isso, as telas de manutenção e de fornecedores abririam vazias na revisão da
/// App Store, que avalia o aplicativo sem credencial de produção.
///
/// Chamado por `Semente.plantar(em:agora:)`, depois de plantar os equipamentos:
///
///     SementeDeGestao.plantar(em: contexto, agora: agora)
///
/// Nada aqui entra na fila de sincronização, e a demonstração não grava na
/// rede (a manutenção abre só para leitura).
@MainActor
enum SementeDeGestao {

    static func plantar(em contexto: ModelContext, agora: Date = .now, escopo: String = "demonstracao", raiz: URL? = nil) {
        let hoje = DataCivil(agora)
        let unidade = Semente.unidade.valor
        let equipamentos = (try? contexto.fetch(FetchDescriptor<EquipamentoLocal>())) ?? []
        func nome(_ id: String) -> String { equipamentos.first { $0.identificador == id }?.nome ?? "Equipamento" }
        let millis = Int64(agora.timeIntervalSince1970 * 1000)
        let dia: Int64 = 86_400_000

        let manutencao = ManutencaoRemota(
            planos: [
                .init(id: "plano-camara-condensador", unidadeId: unidade, equipamentoId: "eq-camara", equipamentoNome: nome("eq-camara"),
                      titulo: "Limpeza do condensador", periodicidade: PeriodicidadeDeManutencao.mensal.rawValue,
                      inicio: hoje.somandoMeses(-6).iso, ultimaRealizacao: hoje.somandoDias(-35).iso,
                      realizacoes: [.init(feitaEm: hoje.somandoDias(-35).iso, porNome: "Frio Sul Refrigeração", observacao: "Filtro trocado")],
                      observacoes: "Frio Sul Refrigeração · (11) 4000-0000"),
                .init(id: "plano-freezer-degelo", unidadeId: unidade, equipamentoId: "eq-freezer-1", equipamentoNome: nome("eq-freezer-1"),
                      titulo: "Degelo e limpeza interna", periodicidade: PeriodicidadeDeManutencao.trimestral.rawValue,
                      inicio: hoje.somandoMeses(-4).iso, ultimaRealizacao: hoje.somandoDias(-60).iso)
            ],
            chamados: [
                .init(id: "chamado-camara-porta", unidadeId: unidade, equipamentoId: "eq-camara", equipamentoNome: nome("eq-camara"),
                      descricao: "A borracha da porta não veda e a temperatura sobe no fim da tarde.",
                      urgencia: UrgenciaDoChamado.alta.rawValue, situacao: SituacaoDoChamado.emAtendimento.rawValue,
                      abertoPorNome: "Equipe da cozinha", abertoEmMillis: millis - 2 * dia,
                      atendimentoPorNome: "Ana Paula Ribeiro", atendimentoEmMillis: millis - dia),
                .init(id: "chamado-balcao-ruido", unidadeId: unidade, equipamentoId: "eq-balcao", equipamentoNome: nome("eq-balcao"),
                      descricao: "Ruído alto na resistência ao ligar pela manhã.",
                      urgencia: UrgenciaDoChamado.baixa.rawValue, situacao: SituacaoDoChamado.resolvido.rawValue,
                      abertoPorNome: "Equipe da cozinha", abertoEmMillis: millis - 20 * dia,
                      resolucao: "Técnico reapertou a fixação da resistência.",
                      resolvidoPorNome: "Ana Paula Ribeiro", resolvidoEmMillis: millis - 18 * dia)
            ],
            calibracoes: [
                .init(id: "calibracao-camara-1", unidadeId: unidade, equipamentoId: "eq-camara", equipamentoNome: nome("eq-camara"),
                      instrumento: "Termômetro espeto TP-101", calibradoEm: hoje.somandoMeses(-11).somandoDias(-10).iso,
                      padraoDeReferencia: "Termômetro padrão RBC, certificado 4471", desvioC: 0.3, toleranciaC: 1, validadeMeses: 12,
                      registradaPorNome: "Ana Paula Ribeiro", registradaEmMillis: millis - 340 * dia),
                .init(id: "calibracao-freezer-1", unidadeId: unidade, equipamentoId: "eq-freezer-1", equipamentoNome: nome("eq-freezer-1"),
                      instrumento: "Termômetro de painel", calibradoEm: hoje.somandoDias(-15).iso,
                      padraoDeReferencia: "Termômetro padrão RBC, certificado 4471", desvioC: -0.4, toleranciaC: 1, validadeMeses: 12,
                      registradaPorNome: "Ana Paula Ribeiro", registradaEmMillis: millis - 15 * dia)
            ]
        )

        let fornecedores = [
            Fornecedor(id: "forn-serra-azul", nome: "Laticínios Serra Azul", cnpj: "12345678000190", contato: "(11) 4000-1000",
                       categorias: ["Laticínios"],
                       documentos: [.init(tipo: "Licença sanitária", numero: "LS-2231", validade: hoje.somandoDias(-3).iso),
                                    .init(tipo: "Registro no SIF", numero: "4471", validade: hoje.somandoMeses(8).iso)]),
            Fornecedor(id: "forn-hortifruti", nome: "Hortifrúti Bom Campo", contato: "compras@bomcampo.example",
                       categorias: ["Hortifrúti"],
                       documentos: [.init(tipo: "Alvará de funcionamento", validade: hoje.somandoDias(12).iso)]),
            Fornecedor(id: "forn-carnes", nome: "Frigorífico Vale Verde", cnpj: "98765432000110",
                       categorias: ["Carnes", "Aves"],
                       documentos: [.init(tipo: "Registro no SIF", numero: "1290", validade: hoje.somandoMeses(14).iso),
                                    .init(tipo: "Laudo de potabilidade da água", validade: nil)])
        ]

        let iso = ISO8601DateFormatter()
        let mural = MuralRemoto(gestao: true, avisos: [
            AvisoDoMural(id: "aviso-higiene-maos", titulo: "Nova rotina de higiene das mãos",
                         texto: "A partir de segunda, a lavagem das mãos é registrada no início de cada turno. O POP atualizado está na pasta de documentos.",
                         importante: true, unidadeId: unidade, unidadeNome: "Vila Nova", autorNome: "Ana Paula Ribeiro",
                         publicadoEm: iso.string(from: agora.addingTimeInterval(-86_400)),
                         leitura: [.init(pessoaId: "prof-cozinha", nome: "Equipe da cozinha", perfil: "EQUIPE_COZINHA")]),
            AvisoDoMural(id: "aviso-visita", titulo: "Visita técnica na próxima semana",
                         texto: "Deixe as planilhas de temperatura em dia e os produtos etiquetados. A visita segue o roteiro da RDC 216.",
                         unidadeNome: nil, validoAte: hoje.somandoDias(10).iso, autorNome: "Ana Paula Ribeiro",
                         publicadoEm: iso.string(from: agora.addingTimeInterval(-3 * 86_400)),
                         leitura: [.init(pessoaId: "prof-cozinha", nome: "Equipe da cozinha", perfil: "EQUIPE_COZINHA",
                                         lidoEm: iso.string(from: agora.addingTimeInterval(-2 * 86_400)))])
        ])

        // Treinamentos: um curso atribuído com prazo, um em dia e um vencido, para
        // a lista abrir com as três situações. Os cursos vêm do pacote.
        let treinamentos = TreinamentosNoAparelho(
            ultima: MeusTreinamentos(hoje: hoje.iso, situacoes: [
                SituacaoDoTreinamento(cursoId: "higiene-das-maos", situacao: "pendente", atribuido: true,
                                      prazo: hoje.somandoDias(5).iso),
                SituacaoDoTreinamento(cursoId: "temperaturas-seguras", situacao: "em-dia", atribuido: true, nota: 90,
                                      validoAte: hoje.somandoMeses(9).iso),
                SituacaoDoTreinamento(cursoId: "validade-e-identificacao", situacao: "vencido", atribuido: true, nota: 80,
                                      validoAte: hoje.somandoDias(-10).iso)
            ]),
            atualizadaEm: agora
        )

        var copiaDaManutencao = CopiasDeGestao.manutencao(escopo: escopo)
        var copiaDosFornecedores = CopiasDeGestao.fornecedores(escopo: escopo)
        var copiaDoMural = CopiasDeGestao.mural(escopo: escopo)
        var copiaDosTreinamentos = CopiasDeGestao.treinamentos(escopo: escopo)
        if let raiz {
            copiaDaManutencao.raiz = raiz; copiaDosFornecedores.raiz = raiz; copiaDoMural.raiz = raiz
            copiaDosTreinamentos.raiz = raiz
        }
        try? copiaDaManutencao.guardar(manutencao, em: agora)
        try? copiaDosFornecedores.guardar(fornecedores, em: agora)
        try? copiaDoMural.guardar(mural, em: agora)
        try? copiaDosTreinamentos.guardar(treinamentos, em: agora)
    }
}
