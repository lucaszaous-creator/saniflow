import Foundation
import SwiftData
import SaniflowKit

/// Dados de demonstração.
///
/// Existem para que a implantação assistida possa mostrar o aplicativo
/// funcionando antes de a carteira do cliente ser importada, e para que a revisão
/// da App Store consiga avaliar o produto sem credencial de produção.
///
/// São plantados uma única vez, marcados na sessão, e nada aqui vai para a fila
/// de sincronização: dado de demonstração que sobe para o servidor vira dado de
/// cliente no relatório do mês seguinte.
@MainActor
enum Semente {

    static let unidade = Id("unidade-vila-nova")
    static let profissional = Id("prof-ana")

    static func plantar(em contexto: ModelContext, agora: Date = .now) {
        let calendario = Calendar.brasileiro
        let hoje = calendario.startOfDay(for: agora)

        // ── Unidades ──────────────────────────────────────────────────────
        contexto.insert(UnidadeLocal(
            identificador: unidade.valor, nome: "Vila Nova",
            segmento: Segmento.cozinhaIndustrial.rawValue, municipio: "São Paulo", uf: "SP",
            responsavelLocal: "C. Nogueira", atualizadoEm: agora
        ))
        contexto.insert(UnidadeLocal(
            identificador: "unidade-bom-prato", nome: "Restaurante Bom Prato",
            segmento: Segmento.restaurante.rawValue, municipio: "São Paulo", uf: "SP",
            atualizadoEm: agora
        ))
        contexto.insert(UnidadeLocal(
            identificador: "unidade-aurora", nome: "E.M. Aurora",
            segmento: Segmento.alimentacaoEscolar.rawValue, municipio: "São Paulo", uf: "SP",
            atualizadoEm: agora
        ))

        // ── Profissionais ─────────────────────────────────────────────────
        contexto.insert(ProfissionalLocal(
            identificador: profissional.valor, nome: "Ana Paula Ribeiro",
            email: "ana@bopra.example", perfil: Perfil.responsavelTecnica.rawValue,
            registroProfissional: "CRN-3 12345",
            unidades: [unidade.valor, "unidade-bom-prato", "unidade-aurora"],
            modulos: Modulo.allCases.map(\.rawValue)
        ))
        contexto.insert(ProfissionalLocal(
            identificador: "prof-cozinha", nome: "Equipe da cozinha",
            email: "cozinha@vilanova.com.br", perfil: Perfil.equipeCozinha.rawValue,
            unidades: [unidade.valor],
            modulos: [Modulo.etiquetagem.rawValue, Modulo.validades.rawValue, Modulo.temperaturas.rawValue]
        ))

        // ── Regras de validade ────────────────────────────────────────────
        let manual = "Manual de boas práticas da unidade · rev. 4"
        let congelado = RegraDeValidade(quantidade: 90, unidade: .dias, normaReferencia: manual)!
        let resfriado = RegraDeValidade(quantidade: 3, unidade: .dias, normaReferencia: manual)!
        let ambiente = RegraDeValidade(quantidade: 4, unidade: .horas, normaReferencia: manual)!
        let regras = Serializacao.texto(regras: [
            .congelado: congelado, .resfriado: resfriado, .ambiente: ambiente
        ])

        let produtos: [(String, String, String, String?)] = [
            ("prod-frango", "Frango grelhado desfiado", "Aves", nil),
            ("prod-arroz", "Arroz cozido", "Guarnições", nil),
            ("prod-feijao", "Feijão carioca", "Guarnições", nil),
            ("prod-pure", "Purê de batata rústico", "Guarnições", "ficha-pure"),
            ("prod-bechamel", "Molho bechamel", "Molhos", nil),
            ("prod-carne", "Carne moída refogada", "Carnes", nil)
        ]
        for (identificador, nome, categoria, ficha) in produtos {
            contexto.insert(ProdutoLocal(
                identificador: identificador, unidadeId: unidade.valor, nome: nome,
                categoria: categoria, regrasJson: regras, fichaTecnicaId: ficha
            ))
        }

        // ── Equipamentos ──────────────────────────────────────────────────
        let equipamentos: [(String, String, Double?, Double?, [String])] = [
            ("eq-freezer-1", "Freezer 01", -22, -18, ["manha", "tarde"]),
            ("eq-freezer-2", "Freezer 02", -22, -18, ["manha", "tarde"]),
            ("eq-camara", "Câmara fria", 2, 6, ["manha", "tarde"]),
            ("eq-geladeira-1", "Geladeira 01", 2, 6, ["manha", "tarde"]),
            ("eq-geladeira-2", "Geladeira 02", 2, 6, ["manha", "tarde"]),
            ("eq-balcao", "Balcão quente", 60, nil, ["manha", "tarde", "noite"])
        ]
        for (identificador, nome, minimo, maximo, turnos) in equipamentos {
            contexto.insert(EquipamentoLocal(
                identificador: identificador, unidadeId: unidade.valor, nome: nome,
                minimo: minimo, maximo: maximo, turnos: turnos
            ))
        }
        // Manutenção, fornecedores e mural da demonstração (telas de gestão).
        SementeDeGestao.plantar(em: contexto, agora: agora)

        // ── Roteiro ───────────────────────────────────────────────────────
        let roteiro = RoteiroRdc216.roteiro()
        contexto.insert(RoteiroLocal(
            identificador: roteiro.id.valor, nome: roteiro.nome, versao: roteiro.versao,
            itensJson: Serializacao.texto(itens: roteiro.itens)
        ))

        // ── Documentos ────────────────────────────────────────────────────
        func dia(_ deslocamento: Int, unidade: Calendar.Component = .day) -> Date {
            calendario.date(byAdding: unidade, value: deslocamento, to: hoje) ?? hoje
        }

        contexto.insert(DocumentoLocal(
            identificador: "doc-manual", unidadeId: unidade.valor,
            titulo: "Manual de boas práticas", tipo: TipoDocumento.manualBoasPraticas.rawValue,
            versao: 4, emitidoEm: dia(-8, unidade: .month), venceEm: dia(16, unidade: .month)
        ))
        contexto.insert(DocumentoLocal(
            identificador: "doc-agua", unidadeId: unidade.valor,
            titulo: "Laudo de potabilidade da água", tipo: TipoDocumento.laudoAgua.rawValue,
            versao: 2, emitidoEm: dia(-5, unidade: .month), venceEm: dia(21)
        ))
        contexto.insert(DocumentoLocal(
            identificador: "doc-pragas", unidadeId: unidade.valor,
            titulo: "Controle integrado de pragas", tipo: TipoDocumento.laudoPragas.rawValue,
            versao: 6, emitidoEm: dia(-2, unidade: .month), venceEm: dia(4, unidade: .month)
        ))

        // ── Agenda ────────────────────────────────────────────────────────
        func horario(_ deslocamentoEmDias: Int, _ hora: Int, _ minuto: Int) -> Date {
            calendario.date(
                bySettingHour: hora, minute: minuto, second: 0, of: dia(deslocamentoEmDias)
            ) ?? hoje
        }

        let compromissos: [(String, String, String, Date, TipoCompromisso, SituacaoCompromisso)] = [
            ("comp-1", "unidade-bom-prato", "Restaurante Bom Prato", horario(0, 8, 30), .visitaTecnica, .concluida),
            ("comp-2", "unidade-aurora", "E.M. Aurora", horario(0, 14, 0), .reinspecao, .agendada),
            ("comp-3", unidade.valor, "Vila Nova", horario(2, 9, 0), .visitaTecnica, .agendada),
            ("comp-4", "unidade-bom-prato", "Restaurante Bom Prato", horario(7, 10, 30), .visitaTecnica, .agendada)
        ]
        for (identificador, unidadeId, nomeDaUnidade, quando, tipo, situacao) in compromissos {
            contexto.insert(CompromissoLocal(
                identificador: identificador, unidadeId: unidadeId, nomeDaUnidade: nomeDaUnidade,
                profissionalId: profissional.valor, quando: quando,
                tipo: tipo.rawValue, situacao: situacao.rawValue
            ))
        }

        // ── Insumos e ficha técnica ───────────────────────────────────────
        plantarFicha(em: contexto, agora: agora)

        // ── Lotes ─────────────────────────────────────────────────────────
        let autoria = Autoria(
            profissionalId: profissional, nome: "Ana Paula Ribeiro",
            registroProfissional: "CRN-3 12345", em: agora
        )

        // Cada lote nasce da regra do próprio produto: a manipulação fica no dia
        // que, com o prazo da conservação, leva ao vencimento pedido. Assim o
        // código (L-DDMM-NN, do dia da manipulação), a validade e a regra do
        // rastreio contam a mesma história em qualquer dia em que a demonstração
        // for aberta. Um vencido, um que vence hoje e um amanhã existem de
        // propósito: são o que o controle de validade precisa mostrar.
        let lotes: [(String, String, String, Int, Conservacao, String, Double)] = [
            ("lote-bechamel", "prod-bechamel", "Molho bechamel", -1, .resfriado, "Geladeira 2", 3),
            ("lote-carne", "prod-carne", "Carne moída refogada", 0, .congelado, "Freezer 1", 8),
            ("lote-pure", "prod-pure", "Purê de batata rústico", 1, .resfriado, "Geladeira 1", 12),
            ("lote-arroz", "prod-arroz", "Arroz cozido", 26, .congelado, "Freezer 2", 6),
            ("lote-feijao", "prod-feijao", "Feijão carioca", 31, .congelado, "Freezer 2", 7),
            ("lote-frango", "prod-frango", "Frango grelhado desfiado", 88, .congelado, "Freezer 1", 12)
        ]
        let regraDa: [Conservacao: RegraDeValidade] = [.congelado: congelado, .resfriado: resfriado]
        var sequencialDoDia: [Date: Int] = [:]

        for (identificador, produtoId, nome, venceEmDias, conservacao, local, quantidade) in lotes {
            guard let regra = regraDa[conservacao] else { continue }
            let diaDaManipulacao = dia(venceEmDias - regra.quantidade)
            let manipulado = calendario.date(
                bySettingHour: 14, minute: 20, second: 0, of: diaDaManipulacao
            ) ?? hoje
            let vence = calendario.date(
                bySettingHour: 23, minute: 59, second: 0, of: dia(venceEmDias)
            ) ?? hoje
            let sequencial = (sequencialDoDia[diaDaManipulacao] ?? 0) + 1
            sequencialDoDia[diaDaManipulacao] = sequencial
            let codigo = GeradorDeLote.gerar(data: manipulado, sequencial: sequencial, calendario: calendario)
                ?? "L-0101-01"

            contexto.insert(LoteLocal(
                identificador: identificador, unidadeId: unidade.valor, produtoId: produtoId,
                nomeDoProduto: nome, codigo: codigo, manipuladoEm: manipulado, venceEm: vence,
                conservacao: conservacao.rawValue, regraJson: Serializacao.texto(regra),
                regraSugerida: false, quantidade: quantidade, unidadeDeMedida: "un.",
                nomeDoLocal: local, autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome, autorRegistro: autoria.registroProfissional,
                criadoEm: manipulado, etiquetasImpressas: Int(quantidade), pendente: false
            ))

            // O histórico do rastreio é o que o próprio app grava ao etiquetar:
            // o registro do lote (que já conta a primeira emissão) e a guarda no
            // local. Sem isso o rastreio ficaria vazio ao lado de «3 etiquetas».
            // Ids fixos: plantar de novo não duplica o histórico.
            contexto.insert(MovimentoLocal(
                identificador: "\(identificador)-registro", loteId: identificador,
                tipo: TipoDeMovimento.etiquetaEmitida.rawValue, detalhe: "\(codigo) · \(nome)",
                autorId: autoria.profissionalId.valor, autorNome: autoria.nome, em: manipulado
            ))
            contexto.insert(MovimentoLocal(
                identificador: "\(identificador)-armazenado", loteId: identificador,
                tipo: TipoDeMovimento.armazenado.rawValue, detalhe: local,
                autorId: autoria.profissionalId.valor, autorNome: autoria.nome,
                em: manipulado.addingTimeInterval(10 * 60)
            ))
        }

        // ── Temperaturas ──────────────────────────────────────────────────
        //
        // As leituras da manhã, como no Android: a câmara fria fora da faixa
        // (o desvio que a tela precisa mostrar) e a geladeira 01 dentro dela.
        // Sem leitura nenhuma a tela dizia «em dia» sobre equipamentos que
        // ninguém mediu. O que já aconteceu hoje nunca fica no futuro: aberta
        // de madrugada, a demonstração traz leituras de pouco antes.
        func jaAconteceu(_ hora: Int, _ minuto: Int) -> Date {
            min(horario(0, hora, minuto), agora.addingTimeInterval(-15 * 60))
        }
        let leituras: [(String, String, String, Double, Double, Double, Date)] = [
            ("medicao-demo-camara", "eq-camara", "Câmara fria", 2, 6, 7.4, jaAconteceu(7, 5)),
            ("medicao-demo-geladeira", "eq-geladeira-1", "Geladeira 01", 2, 6, 3.2, jaAconteceu(7, 2))
        ]
        for (identificador, equipamentoId, nome, minimo, maximo, leitura, em) in leituras {
            contexto.insert(MedicaoLocal(
                identificador: identificador, unidadeId: unidade.valor, equipamentoId: equipamentoId,
                nomeDoEquipamento: nome, minimo: minimo, maximo: maximo, leitura: leitura,
                turno: Turno.de(hora: calendario.component(.hour, from: em)).rawValue,
                autorId: "prof-cozinha", autorNome: "Equipe da cozinha", em: em
            ))
        }

        plantarVisitas(em: contexto, unidade: unidade, calendario: calendario, hoje: hoje)

        try? contexto.save()
    }

    /// Duas visitas encerradas, para o comparativo existir na demonstração.
    ///
    /// Sem elas, o comparativo entre visitas — que é o que a consultoria mostra
    /// ao cliente — só apareceria depois de alguém responder dois roteiros de 48
    /// itens à mão. A demonstração precisa mostrar o produto funcionando, e não
    /// a tela vazia esperando trabalho.
    ///
    /// A de março deixa cinco itens não conformes; a de abril resolve quatro e
    /// mantém um. Esse item mantido é a reincidência, que é o pior achado de uma
    /// inspeção e o motivo de o comparativo existir.
    private static func plantarVisitas(
        em contexto: ModelContext,
        unidade: Id,
        calendario: Calendar,
        hoje: Date
    ) {
        let roteiro = RoteiroRdc216.roteiro()
        let reincidente = roteiro.itens[9].id
        let resolvidos = Set(
            [roteiro.itens[3], roteiro.itens[16], roteiro.itens[27], roteiro.itens[40]].map(\.id)
        )

        func encerrada(_ identificador: String, mesesAtras: Int, naoConformes: Set<Id>, scoreAnterior: Int?) {
            let dia = calendario.date(byAdding: .month, value: -mesesAtras, to: hoje) ?? hoje
            let inicio = calendario.date(bySettingHour: 10, minute: 30, second: 0, of: dia) ?? dia
            let fim = calendario.date(byAdding: .minute, value: 90, to: inicio) ?? inicio

            let visita = VisitaLocal(
                identificador: identificador,
                unidadeId: unidade.valor,
                nomeDaUnidade: "Vila Nova",
                roteiroId: roteiro.id.valor,
                nomeDoRoteiro: roteiro.nome,
                donoId: profissional.valor,
                iniciadaEm: inicio,
                encerradaEm: fim,
                situacao: SituacaoDaVisita.encerrada.rawValue,
                scoreAnterior: scoreAnterior
            )
            visita.assinaturaNome = "C. Nogueira"
            visita.assinaturaCargo = "Gerente da unidade"
            visita.assinaturaEm = fim
            contexto.insert(visita)

            for item in roteiro.itens {
                contexto.insert(
                    RespostaLocal(
                        itemId: item.id.valor,
                        resposta: naoConformes.contains(item.id)
                            ? RespostaDeItem.naoConforme.rawValue
                            : RespostaDeItem.conforme.rawValue,
                        respondidoEm: inicio,
                        visita: visita
                    )
                )
            }
        }

        encerrada("visita-marco", mesesAtras: 2, naoConformes: resolvidos.union([reincidente]), scoreAnterior: nil)
        encerrada("visita-abril", mesesAtras: 1, naoConformes: [reincidente], scoreAnterior: 90)
    }

    /// Os insumos e a ficha do purê que o site mostra.
    ///
    /// Preços e composição são de demonstração. A origem de cada composição fica
    /// marcada como estimada de propósito: rótulo emitido a partir de dado
    /// estimado precisa ser visivelmente estimado.
    private static func plantarFicha(em contexto: ModelContext, agora: Date) {
        let insumos: [(String, String, Double, UnidadeDeMedida, ComposicaoNutricional, Double, [Alergenico], OrigemDaComposicao)] = [
            (
                "insumo-batata", "Batata asterix", 4.50, .quilo,
                ComposicaoNutricional(
                    valorEnergeticoKcal: 77, carboidratosTotaisG: 17.5, acucaresTotaisG: 0.8,
                    proteinasG: 2, gordurasTotaisG: 0.1, fibraAlimentarG: 2.2, sodioMg: 6
                ), 1, [], .tabelaPublica
            ),
            (
                "insumo-leite", "Leite integral", 7.00, .litro,
                ComposicaoNutricional(
                    valorEnergeticoKcal: 61, carboidratosTotaisG: 4.7, acucaresTotaisG: 4.7,
                    proteinasG: 3.2, gordurasTotaisG: 3.3, gordurasSaturadasG: 1.9, sodioMg: 43
                ), 1.03, [.leite], .rotuloDoFornecedor
            ),
            (
                "insumo-manteiga", "Manteiga sem sal", 35.00, .quilo,
                ComposicaoNutricional(
                    valorEnergeticoKcal: 717, carboidratosTotaisG: 0.1, proteinasG: 0.9,
                    gordurasTotaisG: 81, gordurasSaturadasG: 51, gordurasTransG: 3.3, sodioMg: 11
                ), 1, [.leite], .rotuloDoFornecedor
            ),
            (
                "insumo-sal", "Sal refinado", 2.00, .quilo,
                ComposicaoNutricional(sodioMg: 38_758), 1, [], .tabelaPublica
            )
        ]

        for (identificador, nome, reais, unidadeDeMedida, composicao, densidade, alergenicos, origem) in insumos {
            contexto.insert(InsumoLocal(
                identificador: identificador, unidadeId: unidade.valor, nome: nome,
                precoCentavos: Dinheiro.deReais(reais).centavos,
                precoPorQuantidade: 1, precoPorUnidade: unidadeDeMedida.rawValue,
                composicaoJson: Serializacao.texto(composicao), densidade: densidade,
                alergenicos: alergenicos.map(\.rawValue),
                origemDaComposicao: origem.rawValue,
                referenciaDaComposicao: origem == .tabelaPublica
                    ? "Tabela de composição · a confirmar na implantação" : nil
            ))
        }

        let ingredientes = [
            IngredienteDaFicha(
                insumoId: Id("insumo-batata"), nome: "Batata asterix",
                quantidadeBruta: Quantidade(6000, .grama), fatorDeCorrecao: 1.18,
                observacao: "Perda de casca e olhos"
            ),
            IngredienteDaFicha(
                insumoId: Id("insumo-leite"), nome: "Leite integral",
                quantidadeBruta: Quantidade(1200, .mililitro)
            ),
            IngredienteDaFicha(
                insumoId: Id("insumo-manteiga"), nome: "Manteiga sem sal",
                quantidadeBruta: Quantidade(400, .grama)
            ),
            IngredienteDaFicha(
                insumoId: Id("insumo-sal"), nome: "Sal refinado",
                quantidadeBruta: Quantidade(60, .grama)
            )
        ].compactMap { $0 }

        let passos = [
            PassoDePreparo(ordem: 1, descricao: "Higienizar as batatas conforme o POP de hortifrúti."),
            PassoDePreparo(ordem: 2, descricao: "Descascar e cortar em cubos regulares."),
            PassoDePreparo(ordem: 3, descricao: "Cozinhar em água até que cedam à ponta da faca."),
            PassoDePreparo(
                ordem: 4,
                descricao: "Escorrer e amassar ainda quente, incorporando o leite morno e a manteiga.",
                pontoCritico: true
            ),
            PassoDePreparo(ordem: 5, descricao: "Corrigir o sal e porcionar em cubas de 2 kg."),
            PassoDePreparo(
                ordem: 6,
                descricao: "Resfriar até 4°C em até 6 horas e registrar a curva no aplicativo.",
                pontoCritico: true
            )
        ]

        contexto.insert(FichaLocal(
            identificador: "ficha-pure", unidadeId: unidade.valor,
            nome: "Purê de batata rústico", tipo: "Guarnições", versao: 3, porcoes: 40,
            rendimentoValor: 8000, rendimentoUnidade: UnidadeDeMedida.grama.rawValue,
            tempoDePreparoEmMinutos: 45, conservacao: Conservacao.resfriado.rawValue,
            validadeEmDias: 3,
            ingredientesJson: Serializacao.texto(ingredientes),
            modoDePreparoJson: Serializacao.texto(passos),
            utensilios: ["Caldeirão 40 L", "Espremedor industrial", "Cubas 1/1 de 100 mm"],
            atualizadaEm: agora
        ))
    }
}
