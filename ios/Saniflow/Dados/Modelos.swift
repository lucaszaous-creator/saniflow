import Foundation
import SwiftData
import SaniflowKit

@Model
final class VersaoDeRegistroLocal {
    @Attribute(.unique) var chave: String
    var versao: Int
    init(chave: String, versao: Int) { self.chave = chave; self.versao = versao }
}

/// Tabelas do banco local.
///
/// O banco do aparelho não é cache: é a fonte da verdade enquanto não há sinal.
/// Tudo o que a equipe registra em campo nasce aqui, com id gerado no aparelho, e
/// sobe depois. Por isso nenhum modelo depende de id atribuído pelo servidor — a
/// chave é a mesma nos dois lados.
///
/// Os campos são achatados de propósito: `#Predicate` e `SortDescriptor` só
/// alcançam propriedade simples, e o banco precisa responder rápido a "o que
/// vence nas próximas 48 horas" com o celular na mão de alguém de luva. O que não
/// é consultado — regra de validade, leituras de curva, itens de roteiro — vai
/// em JSON.
///
/// Sem `#Index`: a macro é iOS 18 e o piso do aplicativo é o iOS 17. Índice é
/// otimização de consulta, não regra, e subir o piso só para tê-lo excluiria uma
/// geração inteira de iPhone de um produto que ainda não foi publicado. No dia
/// em que o piso subir, os índices voltam em `identificador`, `unidadeId` +
/// `venceEm`, `loteId`, `unidadeId` + `em`, `unidadeId` + `iniciadaEm`,
/// `quando`, `criadaEm` e `registroId` + `registradoEm`.

@Model
final class UnidadeLocal {
    @Attribute(.unique) var identificador: String
    var nome: String
    var segmento: String
    var municipio: String?
    var uf: String?
    var responsavelLocal: String?
    var timeZone: String?
    var ativa: Bool
    var atualizadoEm: Date

    init(
        identificador: String, nome: String, segmento: String, municipio: String? = nil,
        uf: String? = nil, responsavelLocal: String? = nil, ativa: Bool = true, atualizadoEm: Date, timeZone: String? = nil
    ) {
        self.identificador = identificador; self.nome = nome; self.segmento = segmento
        self.municipio = municipio; self.uf = uf; self.responsavelLocal = responsavelLocal
        self.ativa = ativa; self.atualizadoEm = atualizadoEm
        self.timeZone = timeZone
    }

    var dominio: Unidade {
        Unidade(
            id: Id(identificador), nome: nome,
            segmento: Segmento(rawValue: segmento) ?? .cozinhaIndustrial,
            municipio: municipio, uf: uf, responsavelLocal: responsavelLocal, ativa: ativa
        )
    }
}

@Model
final class ProfissionalLocal {
    @Attribute(.unique) var identificador: String
    var nome: String
    var email: String
    var perfil: String
    var registroProfissional: String?
    var unidades: [String]
    var modulos: [String]
    var ativo: Bool

    var modulosPorUnidadeJson: String = "{}"

    init(
        identificador: String, nome: String, email: String, perfil: String,
        registroProfissional: String? = nil, unidades: [String] = [],
        modulos: [String] = [], ativo: Bool = true
    ) {
        self.identificador = identificador; self.nome = nome; self.email = email
        self.perfil = perfil; self.registroProfissional = registroProfissional
        self.unidades = unidades; self.modulos = modulos; self.ativo = ativo
    }

    var dominio: Profissional {
        Profissional(
            id: Id(identificador), nome: nome, email: email,
            perfil: Perfil.recebidoDaApi(perfil),
            registroProfissional: registroProfissional,
            unidades: Set(unidades.map(Id.init)),
            modulos: Set(modulos.compactMap(Modulo.init(rawValue:))),
            ativo: ativo
        )
    }
}

@Model
final class ProdutoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var nome: String
    var categoria: String?
    /// Regras de validade por conservação, serializadas em JSON.
    var regrasJson: String
    var fichaTecnicaId: String?
    var ativo: Bool

    init(
        identificador: String, unidadeId: String, nome: String, categoria: String? = nil,
        regrasJson: String = "{}", fichaTecnicaId: String? = nil, ativo: Bool = true
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.nome = nome
        self.categoria = categoria; self.regrasJson = regrasJson
        self.fichaTecnicaId = fichaTecnicaId; self.ativo = ativo
    }

    var dominio: Produto {
        Produto(
            id: Id(identificador), unidadeId: Id(unidadeId), nome: nome, categoria: categoria,
            regras: Serializacao.regras(de: regrasJson),
            fichaTecnicaId: fichaTecnicaId.map(Id.init), ativo: ativo
        )
    }
}

@Model
final class EquipamentoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var nome: String
    var minimo: Double?
    var maximo: Double?
    var turnos: [String]
    var ativo: Bool

    init(
        identificador: String, unidadeId: String, nome: String,
        minimo: Double?, maximo: Double?, turnos: [String] = ["manha", "tarde"], ativo: Bool = true
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.nome = nome
        self.minimo = minimo; self.maximo = maximo; self.turnos = turnos; self.ativo = ativo
    }

    var dominio: Equipamento? {
        guard let faixa = FaixaTemperatura(minimo: minimo, maximo: maximo) else { return nil }
        return Equipamento(
            id: Id(identificador), unidadeId: Id(unidadeId), nome: nome, faixa: faixa,
            turnosObrigatorios: Set(turnos.compactMap(Turno.init(rawValue:))), ativo: ativo
        )
    }
}

@Model
final class LoteLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var produtoId: String
    var nomeDoProduto: String
    var codigo: String
    var reservaId: String?
    var timeZone: String?
    var manipuladoEm: Date
    var venceEm: Date
    var conservacao: String
    /// Regra aplicada no momento da etiquetagem, guardada para o lote seguir explicável.
    var regraJson: String
    var regraSugerida: Bool
    var quantidade: Double
    var unidadeDeMedida: String
    var nomeDoLocal: String?
    var autorId: String
    var autorNome: String
    var autorRegistro: String?
    var criadoEm: Date
    var etiquetasImpressas: Int
    var baixaMotivo: String?
    var baixaQuantidade: Double?
    var baixaObservacao: String?
    var baixaCustoEstimado: Int?
    var baixaEm: Date?
    /// Degraus de alerta já disparados: evita repetir o aviso a cada abertura.
    var alertasEnviados: [String]
    var pendente: Bool

    init(
        identificador: String, unidadeId: String, produtoId: String, nomeDoProduto: String,
        codigo: String, manipuladoEm: Date, venceEm: Date, conservacao: String,
        regraJson: String, regraSugerida: Bool, quantidade: Double, unidadeDeMedida: String,
        nomeDoLocal: String? = nil, autorId: String, autorNome: String,
        autorRegistro: String? = nil, criadoEm: Date, etiquetasImpressas: Int = 0,
        alertasEnviados: [String] = [], pendente: Bool = true, reservaId: String? = nil, timeZone: String? = nil
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.produtoId = produtoId
        self.nomeDoProduto = nomeDoProduto; self.codigo = codigo; self.manipuladoEm = manipuladoEm
        self.venceEm = venceEm; self.conservacao = conservacao; self.regraJson = regraJson
        self.regraSugerida = regraSugerida; self.quantidade = quantidade
        self.unidadeDeMedida = unidadeDeMedida; self.nomeDoLocal = nomeDoLocal
        self.autorId = autorId; self.autorNome = autorNome; self.autorRegistro = autorRegistro
        self.criadoEm = criadoEm; self.etiquetasImpressas = etiquetasImpressas
        self.alertasEnviados = alertasEnviados; self.pendente = pendente
        self.reservaId = reservaId
        self.timeZone = timeZone
    }

    var ativo: Bool { baixaEm == nil }

    var dominio: Lote {
        let regra = Serializacao.regra(de: regraJson)
        let autoria = Autoria(
            profissionalId: Id(autorId), nome: autorNome,
            registroProfissional: autorRegistro, em: criadoEm
        )

        return Lote(
            id: Id(identificador),
            unidadeId: Id(unidadeId),
            produtoId: Id(produtoId),
            nomeDoProduto: nomeDoProduto,
            codigo: codigo,
            validade: ValidadeCalculada(
                manipuladoEm: manipuladoEm, venceEm: venceEm, regraAplicada: regra,
                conservacao: Conservacao(rawValue: conservacao) ?? .resfriado,
                regraSugerida: regra != nil && regraSugerida
            ),
            quantidade: quantidade,
            unidadeDeMedida: unidadeDeMedida,
            nomeDoLocal: nomeDoLocal,
            autoria: autoria,
            baixa: baixaMotivo.flatMap(MotivoDeBaixa.init(rawValue:)).map { motivo in
                BaixaDeLote(
                    motivo: motivo,
                    quantidade: baixaQuantidade ?? quantidade,
                    observacao: baixaObservacao,
                    autoria: Autoria(
                        profissionalId: Id(autorId), nome: autorNome,
                        registroProfissional: autorRegistro, em: baixaEm ?? criadoEm
                    ),
                    custoEstimado: baixaCustoEstimado
                )
            },
            etiquetasImpressas: etiquetasImpressas
        )
    }

    var degrausJaEnviados: Set<DegrauDeAlerta> {
        Set(alertasEnviados.compactMap(DegrauDeAlerta.init(rawValue:)))
    }
}

@Model
final class MovimentoLocal {
    @Attribute(.unique) var identificador: String
    var loteId: String
    var tipo: String
    var detalhe: String?
    var temperatura: Double?
    var autorId: String
    var autorNome: String
    var em: Date
    var latitude: Double?
    var longitude: Double?

    init(
        identificador: String, loteId: String, tipo: String, detalhe: String? = nil,
        temperatura: Double? = nil, autorId: String, autorNome: String, em: Date,
        latitude: Double? = nil, longitude: Double? = nil
    ) {
        self.identificador = identificador; self.loteId = loteId; self.tipo = tipo
        self.detalhe = detalhe; self.temperatura = temperatura; self.autorId = autorId
        self.autorNome = autorNome; self.em = em
        self.latitude = latitude; self.longitude = longitude
    }

    var dominio: MovimentoDeLote {
        MovimentoDeLote(
            id: Id(identificador), loteId: Id(loteId),
            tipo: TipoDeMovimento(rawValue: tipo) ?? .armazenado,
            detalhe: detalhe, temperatura: temperatura,
            autoria: Autoria(
                profissionalId: Id(autorId), nome: autorNome, em: em,
                onde: (latitude != nil && longitude != nil)
                    ? Coordenada(latitude: latitude!, longitude: longitude!) : nil
            )
        )
    }
}

@Model
final class MedicaoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var equipamentoId: String
    var nomeDoEquipamento: String
    var minimo: Double?
    var maximo: Double?
    var leitura: Double
    var turno: String
    var autorId: String
    var autorNome: String
    var autorRegistro: String?
    var em: Date
    var acaoCorretiva: String?
    var acaoCorretivaEm: Date?

    init(
        identificador: String, unidadeId: String, equipamentoId: String,
        nomeDoEquipamento: String, minimo: Double?, maximo: Double?, leitura: Double,
        turno: String, autorId: String, autorNome: String, autorRegistro: String? = nil, em: Date
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId
        self.equipamentoId = equipamentoId; self.nomeDoEquipamento = nomeDoEquipamento
        self.minimo = minimo; self.maximo = maximo; self.leitura = leitura; self.turno = turno
        self.autorId = autorId; self.autorNome = autorNome
        self.autorRegistro = autorRegistro; self.em = em
    }

    var dominio: MedicaoDeTemperatura? {
        guard let faixa = FaixaTemperatura(minimo: minimo, maximo: maximo) else { return nil }
        let autoria = Autoria(
            profissionalId: Id(autorId), nome: autorNome,
            registroProfissional: autorRegistro, em: em
        )
        return MedicaoDeTemperatura(
            id: Id(identificador), unidadeId: Id(unidadeId), equipamentoId: Id(equipamentoId),
            nomeDoEquipamento: nomeDoEquipamento, faixa: faixa, leitura: leitura,
            turno: Turno(rawValue: turno) ?? .manha, autoria: autoria,
            acaoCorretiva: acaoCorretiva.map {
                AcaoCorretiva(
                    descricao: $0,
                    autoria: Autoria(
                        profissionalId: Id(autorId), nome: autorNome,
                        registroProfissional: autorRegistro, em: acaoCorretivaEm ?? em
                    )
                )
            }
        )
    }
}

@Model
final class ResfriamentoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var loteId: String?
    var nomeDoProduto: String
    var codigoDoLote: String?
    var iniciadoEm: Date
    var temperaturaInicial: Double
    var temperaturaAlvo: Double
    var limiteEmHoras: Int
    /// Leituras em JSON: a sequência é o dado e nunca é colapsada.
    var leiturasJson: String
    var concluidoEm: Date?
    var autorId: String
    var autorNome: String
    /// Identificador da Live Activity em curso, para atualizar e encerrar a certa.
    var atividadeAoVivo: String?

    init(
        identificador: String, unidadeId: String, loteId: String? = nil, nomeDoProduto: String,
        codigoDoLote: String? = nil, iniciadoEm: Date, temperaturaInicial: Double,
        temperaturaAlvo: Double = 4, limiteEmHoras: Int = 6, leiturasJson: String = "[]",
        concluidoEm: Date? = nil, autorId: String, autorNome: String, atividadeAoVivo: String? = nil
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.loteId = loteId
        self.nomeDoProduto = nomeDoProduto; self.codigoDoLote = codigoDoLote
        self.iniciadoEm = iniciadoEm; self.temperaturaInicial = temperaturaInicial
        self.temperaturaAlvo = temperaturaAlvo; self.limiteEmHoras = limiteEmHoras
        self.leiturasJson = leiturasJson; self.concluidoEm = concluidoEm
        self.autorId = autorId; self.autorNome = autorNome; self.atividadeAoVivo = atividadeAoVivo
    }

    var dominio: Resfriamento {
        Resfriamento(
            id: Id(identificador), unidadeId: Id(unidadeId), loteId: loteId.map(Id.init),
            nomeDoProduto: nomeDoProduto, codigoDoLote: codigoDoLote, iniciadoEm: iniciadoEm,
            temperaturaInicial: temperaturaInicial, temperaturaAlvo: temperaturaAlvo,
            limiteEmHoras: limiteEmHoras,
            leituras: Serializacao.leituras(de: leiturasJson),
            concluidoEm: concluidoEm,
            autoria: Autoria(profissionalId: Id(autorId), nome: autorNome, em: iniciadoEm)
        )
    }
}

@Model
final class RoteiroLocal {
    @Attribute(.unique) var identificador: String
    var nome: String
    var segmento: String?
    var versao: Int
    var itensJson: String
    var situacao: String = "publicado"
    var substituiVersao: String?
    var origemId: String?
    var doSistema: Bool = false

    init(
        identificador: String, nome: String, segmento: String? = nil, versao: Int, itensJson: String,
        situacao: String = SituacaoDoRoteiro.publicado.rawValue, substituiVersao: String? = nil,
        origemId: String? = nil, doSistema: Bool = false
    ) {
        self.identificador = identificador; self.nome = nome; self.segmento = segmento
        self.versao = versao; self.itensJson = itensJson; self.situacao = situacao
        self.substituiVersao = substituiVersao; self.origemId = origemId; self.doSistema = doSistema
    }

    /// Itens ilegíveis só caem na RDC 216 quando o modelo é a própria RDC 216.
    /// Em outro modelo, trocar os itens em silêncio daria nota sobre perguntas
    /// que ninguém fez; a lista vazia aparece como modelo quebrado.
    var dominio: Roteiro {
        let itens = Serializacao.itensDeRoteiro(de: itensJson)
            ?? (identificador == RoteiroRdc216.id ? RoteiroRdc216.itens : [])
        return Roteiro(
            id: Id(identificador), nome: nome,
            segmento: segmento.flatMap(Segmento.init(rawValue:)), versao: versao,
            itens: itens,
            substituiVersao: substituiVersao.map(Id.init), origemId: origemId.map(Id.init),
            situacao: SituacaoDoRoteiro.de(codigo: situacao),
            doSistema: doSistema || identificador == RoteiroRdc216.id
        )
    }
}

@Model
final class VisitaLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var nomeDaUnidade: String
    var roteiroId: String
    var nomeDoRoteiro: String
    /// Dono da visita: quem abre é dono até encerrar.
    var donoId: String
    var iniciadaEm: Date
    var encerradaEm: Date?
    var situacao: String
    var scoreAnterior: Int?
    var assinaturaNome: String?
    var assinaturaCargo: String?
    var assinaturaArquivo: String?
    var assinaturaEm: Date?
    var roteiroVersao: Int = 1
    var itensExtrasJson: String = "[]"

    @Relationship(deleteRule: .cascade, inverse: \RespostaLocal.visita)
    var respostas: [RespostaLocal] = []

    @Relationship(deleteRule: .cascade, inverse: \NaoConformidadeLocal.visita)
    var naoConformidades: [NaoConformidadeLocal] = []

    init(
        identificador: String, unidadeId: String, nomeDaUnidade: String, roteiroId: String,
        nomeDoRoteiro: String, donoId: String, iniciadaEm: Date, encerradaEm: Date? = nil,
        situacao: String, scoreAnterior: Int? = nil
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId
        self.nomeDaUnidade = nomeDaUnidade; self.roteiroId = roteiroId
        self.nomeDoRoteiro = nomeDoRoteiro; self.donoId = donoId; self.iniciadaEm = iniciadaEm
        self.encerradaEm = encerradaEm; self.situacao = situacao; self.scoreAnterior = scoreAnterior
    }

    var dominio: Visita {
        var mapa: [Id: RespostaDeVisita] = [:]
        for resposta in respostas {
            mapa[Id(resposta.itemId)] = resposta.dominio
        }

        return Visita(
            id: Id(identificador), unidadeId: Id(unidadeId), nomeDaUnidade: nomeDaUnidade,
            roteiroId: Id(roteiroId), nomeDoRoteiro: nomeDoRoteiro, donoId: Id(donoId),
            iniciadaEm: iniciadaEm, encerradaEm: encerradaEm, respostas: mapa,
            naoConformidades: naoConformidades.map(\.dominio),
            assinatura: assinaturaNome.map {
                Assinatura(
                    nomeDeQuemRecebeu: $0, cargo: assinaturaCargo,
                    tracadoPng: assinaturaArquivo.flatMap {
                        try? Data(contentsOf: URL(fileURLWithPath: $0))
                    },
                    coletadaEm: assinaturaEm ?? iniciadaEm
                )
            },
            situacao: SituacaoDaVisita(rawValue: situacao) ?? .emAndamento,
            scoreAnterior: scoreAnterior,
            roteiroVersao: roteiroVersao,
            itensExtras: Serializacao.itensDeRoteiro(de: itensExtrasJson) ?? []
        )
    }
}

@Model
final class RespostaLocal {
    var itemId: String
    var resposta: String
    var comentario: String?
    var anexos: [String]
    var respondidoEm: Date
    var visita: VisitaLocal?
    /// Valor bruto de item tipado: `sim`, `4.5`, a opção marcada, o texto.
    var valor: String?

    init(
        itemId: String, resposta: String, valor: String? = nil, comentario: String? = nil,
        anexos: [String] = [], respondidoEm: Date, visita: VisitaLocal? = nil
    ) {
        self.itemId = itemId; self.resposta = resposta; self.valor = valor; self.comentario = comentario
        self.anexos = anexos; self.respondidoEm = respondidoEm; self.visita = visita
    }

    var dominio: RespostaDeVisita {
        RespostaDeVisita(
            itemId: Id(itemId),
            resposta: RespostaDeItem(rawValue: resposta) ?? .naoSeAplica,
            valor: valor,
            comentario: comentario,
            anexos: anexos.map {
                Anexo(id: Id($0), caminhoLocal: Anexos.caminho(de: Id($0)), capturadoEm: respondidoEm)
            },
            respondidoEm: respondidoEm
        )
    }
}

@Model
final class NaoConformidadeLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var itemId: String?
    var descricao: String
    var gravidade: String
    var prazo: Date
    var responsavel: String
    var anexos: [String]
    var abertaEm: Date
    var fechadaEm: Date?
    var visita: VisitaLocal?
    // Ciclo da ação corretiva e 5W2H (plano de ação). Opcionais: o banco de quem
    // atualiza o aplicativo migra sem perder apontamento.
    var acaoCorretiva: String?
    var situacaoAcao: String?
    var execucaoDescricao: String?
    var execucaoEm: Date?
    var resultadoEficacia: String?
    var verificacaoDescricao: String?
    var verificacaoEm: Date?
    var porQue: String?
    var onde: String?
    var como: String?
    var custoEstimadoCentavos: Int?

    init(
        identificador: String, unidadeId: String, itemId: String? = nil, descricao: String,
        gravidade: String, prazo: Date, responsavel: String, anexos: [String] = [],
        abertaEm: Date, fechadaEm: Date? = nil, visita: VisitaLocal? = nil
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.itemId = itemId
        self.descricao = descricao; self.gravidade = gravidade; self.prazo = prazo
        self.responsavel = responsavel; self.anexos = anexos; self.abertaEm = abertaEm
        self.fechadaEm = fechadaEm; self.visita = visita
    }

    var dominio: NaoConformidade {
        NaoConformidade(
            id: Id(identificador),
            visitaId: Id(visita?.identificador ?? ""),
            itemId: itemId.map(Id.init),
            descricao: descricao,
            gravidade: Gravidade(rawValue: gravidade) ?? .media,
            prazo: prazo,
            responsavel: responsavel,
            anexos: anexos.map {
                Anexo(id: Id($0), caminhoLocal: Anexos.caminho(de: Id($0)), capturadoEm: abertaEm)
            },
            abertaEm: abertaEm,
            fechadaEm: fechadaEm
        )
        .comAcao(self)
    }
}

private extension NaoConformidade {
    func comAcao(_ linha: NaoConformidadeLocal) -> NaoConformidade {
        var nc = self
        nc.acaoCorretiva = linha.acaoCorretiva
        nc.situacaoDaAcao = linha.situacaoAcao.flatMap(SituacaoDaAcaoCorretiva.init(rawValue:))
        nc.execucaoDescricao = linha.execucaoDescricao
        nc.execucaoEm = linha.execucaoEm
        nc.resultadoEficacia = linha.resultadoEficacia.flatMap(ResultadoDaEficacia.init(rawValue:))
        nc.verificacaoDescricao = linha.verificacaoDescricao
        nc.verificacaoEm = linha.verificacaoEm
        nc.porQue = linha.porQue
        nc.onde = linha.onde
        nc.como = linha.como
        nc.custoEstimadoCentavos = linha.custoEstimadoCentavos.map(Int64.init)
        return nc
    }
}

@Model
final class DocumentoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var titulo: String
    var tipo: String
    var versao: Int
    var emitidoEm: Date
    var venceEm: Date?
    var arquivoCaminho: String?
    var arquivoNome: String?

    init(
        identificador: String, unidadeId: String, titulo: String, tipo: String,
        versao: Int, emitidoEm: Date, venceEm: Date? = nil
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.titulo = titulo
        self.tipo = tipo; self.versao = versao; self.emitidoEm = emitidoEm; self.venceEm = venceEm
    }

    var dominio: Documento {
        Documento(
            id: Id(identificador), unidadeId: Id(unidadeId), titulo: titulo,
            tipo: TipoDocumento(rawValue: tipo) ?? .outro, versao: versao,
            emitidoEm: emitidoEm, venceEm: venceEm
        )
    }
}

@Model
final class CompromissoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var nomeDaUnidade: String
    var profissionalId: String
    var quando: Date
    var duracaoEmMinutos: Int
    var tipo: String
    var situacao: String
    var observacao: String?

    init(
        identificador: String, unidadeId: String, nomeDaUnidade: String, profissionalId: String,
        quando: Date, duracaoEmMinutos: Int = 90, tipo: String, situacao: String,
        observacao: String? = nil
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId
        self.nomeDaUnidade = nomeDaUnidade; self.profissionalId = profissionalId
        self.quando = quando; self.duracaoEmMinutos = duracaoEmMinutos; self.tipo = tipo
        self.situacao = situacao; self.observacao = observacao
    }

    var dominio: Compromisso {
        Compromisso(
            id: Id(identificador), unidadeId: Id(unidadeId), nomeDaUnidade: nomeDaUnidade,
            profissionalId: Id(profissionalId), quando: quando,
            duracaoEmMinutos: duracaoEmMinutos,
            tipo: TipoCompromisso(rawValue: tipo) ?? .visitaTecnica,
            situacao: SituacaoCompromisso(rawValue: situacao) ?? .agendada,
            observacao: observacao
        )
    }
}

@Model
final class InsumoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var nome: String
    var precoCentavos: Int
    var precoPorQuantidade: Double
    var precoPorUnidade: String
    var composicaoJson: String
    var densidade: Double
    var alergenicos: [String]
    var podeConter: [String]
    var origemDaComposicao: String
    var referenciaDaComposicao: String?
    var transgenico: Bool

    init(
        identificador: String, unidadeId: String, nome: String, precoCentavos: Int,
        precoPorQuantidade: Double, precoPorUnidade: String, composicaoJson: String,
        densidade: Double = 1, alergenicos: [String] = [], podeConter: [String] = [],
        origemDaComposicao: String, referenciaDaComposicao: String? = nil, transgenico: Bool = false
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.nome = nome
        self.precoCentavos = precoCentavos; self.precoPorQuantidade = precoPorQuantidade
        self.precoPorUnidade = precoPorUnidade; self.composicaoJson = composicaoJson
        self.densidade = densidade; self.alergenicos = alergenicos; self.podeConter = podeConter
        self.origemDaComposicao = origemDaComposicao
        self.referenciaDaComposicao = referenciaDaComposicao; self.transgenico = transgenico
    }

    var dominio: Insumo? {
        guard let unidadeDeMedida = UnidadeDeMedida(rawValue: precoPorUnidade),
              let preco = Preco(
                  valor: Dinheiro(centavos: precoCentavos),
                  por: Quantidade(precoPorQuantidade, unidadeDeMedida)
              )
        else { return nil }

        return Insumo(
            id: Id(identificador), nome: nome, preco: preco,
            composicaoPor100: Serializacao.composicao(de: composicaoJson),
            densidade: densidade,
            alergenicos: Set(alergenicos.compactMap(Alergenico.init(rawValue:))),
            podeConter: Set(podeConter.compactMap(Alergenico.init(rawValue:))),
            origemDaComposicao: OrigemDaComposicao(rawValue: origemDaComposicao) ?? .estimada,
            referenciaDaComposicao: referenciaDaComposicao,
            transgenico: transgenico
        )
    }
}

@Model
final class FichaLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var nome: String
    var tipo: String?
    var versao: Int
    var porcoes: Int
    var rendimentoValor: Double
    var rendimentoUnidade: String
    var tempoDePreparoEmMinutos: Int?
    var conservacao: String
    var validadeEmDias: Int?
    var ingredientesJson: String
    var modoDePreparoJson: String
    var utensilios: [String]
    var atualizadaEm: Date

    init(
        identificador: String, unidadeId: String, nome: String, tipo: String? = nil,
        versao: Int, porcoes: Int, rendimentoValor: Double, rendimentoUnidade: String,
        tempoDePreparoEmMinutos: Int? = nil, conservacao: String, validadeEmDias: Int? = nil,
        ingredientesJson: String, modoDePreparoJson: String, utensilios: [String] = [],
        atualizadaEm: Date
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.nome = nome
        self.tipo = tipo; self.versao = versao; self.porcoes = porcoes
        self.rendimentoValor = rendimentoValor; self.rendimentoUnidade = rendimentoUnidade
        self.tempoDePreparoEmMinutos = tempoDePreparoEmMinutos; self.conservacao = conservacao
        self.validadeEmDias = validadeEmDias; self.ingredientesJson = ingredientesJson
        self.modoDePreparoJson = modoDePreparoJson; self.utensilios = utensilios
        self.atualizadaEm = atualizadaEm
    }

    var dominio: FichaTecnica? {
        guard let unidade = UnidadeDeMedida(rawValue: rendimentoUnidade) else { return nil }
        return FichaTecnica(
            id: Id(identificador), unidadeId: Id(unidadeId), nome: nome, tipo: tipo,
            versao: versao, porcoes: porcoes,
            rendimento: Quantidade(rendimentoValor, unidade),
            tempoDePreparoEmMinutos: tempoDePreparoEmMinutos,
            conservacao: Conservacao(rawValue: conservacao) ?? .resfriado,
            validadeEmDias: validadeEmDias,
            ingredientes: Serializacao.ingredientes(de: ingredientesJson),
            modoDePreparo: Serializacao.passos(de: modoDePreparoJson),
            utensilios: utensilios,
            atualizadaEm: atualizadaEm
        )
    }
}

@Model
final class ImpressoraLocal {
    @Attribute(.unique) var identificador: String
    var nome: String
    var fabricante: String
    var modelo: String
    var dialeto: String
    var pontosPorMilimetro: Int
    var larguraMaximaEmMm: Int
    var transporte: String
    var padrao: Bool
    var ultimoUsoEm: Date?

    init(
        identificador: String, nome: String, fabricante: String, modelo: String,
        dialeto: String, pontosPorMilimetro: Int, larguraMaximaEmMm: Int,
        transporte: String, padrao: Bool = false, ultimoUsoEm: Date? = nil
    ) {
        self.identificador = identificador; self.nome = nome; self.fabricante = fabricante
        self.modelo = modelo; self.dialeto = dialeto
        self.pontosPorMilimetro = pontosPorMilimetro
        self.larguraMaximaEmMm = larguraMaximaEmMm; self.transporte = transporte
        self.padrao = padrao; self.ultimoUsoEm = ultimoUsoEm
    }

    var dominio: ModeloDeImpressora {
        ModeloDeImpressora(
            fabricante: fabricante, modelo: modelo,
            dialeto: Dialeto(rawValue: dialeto) ?? .escPos,
            pontosPorMilimetro: pontosPorMilimetro,
            larguraMaximaEmMm: larguraMaximaEmMm,
            transportes: [Transporte(rawValue: transporte) ?? .bluetoothLE]
        )
    }
}

@Model
final class TrabalhoDeImpressaoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var nome: String
    var impressora: String
    var criadoEm: Date
    var pausado: Bool
    var concluidoEm: Date?
    var itensJson: String
    var atividadeAoVivo: String?

    init(
        identificador: String, unidadeId: String, nome: String, impressora: String,
        criadoEm: Date, pausado: Bool = false, concluidoEm: Date? = nil,
        itensJson: String, atividadeAoVivo: String? = nil
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.nome = nome
        self.impressora = impressora; self.criadoEm = criadoEm; self.pausado = pausado
        self.concluidoEm = concluidoEm; self.itensJson = itensJson
        self.atividadeAoVivo = atividadeAoVivo
    }

    var dominio: TrabalhoDeImpressao {
        TrabalhoDeImpressao(
            id: Id(identificador), unidadeId: Id(unidadeId), nome: nome, impressora: impressora,
            itens: Serializacao.itensDeImpressao(de: itensJson), criadoEm: criadoEm,
            pausado: pausado, concluidoEm: concluidoEm
        )
    }
}

/// Fila de saída.
///
/// Uma linha por alteração, com o corpo já serializado. Guardar o corpo em vez de
/// reler o registro na hora do envio é o que permite subir a sequência real de
/// edições feitas sem sinal, e não só o estado final.
@Model
final class AlteracaoPendenteLocal {
    @Attribute(.unique) var identificador: String
    var entidade: String
    var registroId: String
    var tipo: String
    var corpo: String
    var criadaEm: Date
    var autorId: String
    var autorNome: String
    var tentativas: Int
    var ultimaTentativaEm: Date?
    var ultimoErro: String?
    var versaoBase: Int?

    init(
        identificador: String, entidade: String, registroId: String, tipo: String,
        corpo: String, criadaEm: Date, autorId: String, autorNome: String,
        tentativas: Int = 0, ultimaTentativaEm: Date? = nil,
        ultimoErro: String? = nil, versaoBase: Int? = nil
    ) {
        self.identificador = identificador; self.entidade = entidade
        self.registroId = registroId; self.tipo = tipo; self.corpo = corpo
        self.criadaEm = criadaEm; self.autorId = autorId; self.autorNome = autorNome
        self.tentativas = tentativas; self.ultimaTentativaEm = ultimaTentativaEm
        self.ultimoErro = ultimoErro; self.versaoBase = versaoBase
    }

    var dominio: AlteracaoPendente {
        AlteracaoPendente(
            id: Id(identificador),
            entidade: Entidade(rawValue: entidade) ?? .lote,
            registroId: Id(registroId),
            tipo: TipoDeAlteracao(rawValue: tipo) ?? .atualizacao,
            corpo: corpo, criadaEm: criadaEm,
            autoria: Autoria(profissionalId: Id(autorId), nome: autorNome, em: criadaEm),
            tentativas: tentativas, ultimaTentativaEm: ultimaTentativaEm,
            ultimoErro: ultimoErro, versaoBase: versaoBase
        )
    }
}

/// Trilha de auditoria local.
///
/// Não existe caminho de exclusão para este modelo no aplicativo. A ausência é
/// deliberada: uma trilha que pode ser apagada não vale como evidência, e é
/// evidência que o cliente está comprando.
@Model
final class EventoDeTrilhaLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String?
    var entidade: String
    var registroId: String
    var acao: String
    var descricao: String
    var autorId: String
    var autorNome: String
    var autorRegistro: String?
    var latitude: Double?
    var longitude: Double?
    var valorAnterior: String?
    var valorNovo: String?
    var corrigeEvento: String?
    var registradoEm: Date
    var pendente: Bool

    init(
        identificador: String, unidadeId: String? = nil, entidade: String, registroId: String,
        acao: String, descricao: String, autorId: String, autorNome: String,
        autorRegistro: String? = nil, latitude: Double? = nil, longitude: Double? = nil,
        valorAnterior: String? = nil, valorNovo: String? = nil, corrigeEvento: String? = nil,
        registradoEm: Date, pendente: Bool = true
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId
        self.entidade = entidade; self.registroId = registroId; self.acao = acao
        self.descricao = descricao; self.autorId = autorId; self.autorNome = autorNome
        self.autorRegistro = autorRegistro; self.latitude = latitude; self.longitude = longitude
        self.valorAnterior = valorAnterior; self.valorNovo = valorNovo
        self.corrigeEvento = corrigeEvento; self.registradoEm = registradoEm
        self.pendente = pendente
    }

    var dominio: EventoDeTrilha {
        EventoDeTrilha(
            id: Id(identificador), unidadeId: unidadeId.map(Id.init),
            entidade: Entidade(rawValue: entidade) ?? .lote, registroId: Id(registroId),
            acao: AcaoDeTrilha(rawValue: acao) ?? .alteracao, descricao: descricao,
            autoria: Autoria(
                profissionalId: Id(autorId), nome: autorNome,
                registroProfissional: autorRegistro, em: registradoEm,
                onde: (latitude != nil && longitude != nil)
                    ? Coordenada(latitude: latitude!, longitude: longitude!) : nil
            ),
            valorAnterior: valorAnterior, valorNovo: valorNovo,
            corrigeEvento: corrigeEvento.map(Id.init), registradoEm: registradoEm
        )
    }
}

/// Faixa de sequencial de lote reservada para este aparelho no dia.
@Model
final class FaixaDeSequencialLocal {
    @Attribute(.unique) var chave: String
    var unidadeId: String
    var data: Date
    var inicio: Int
    var fim: Int
    var proximo: Int
    var reservaId: String?
    var requestId: String?
    var deviceId: String?
    var timeZone: String?

    init(chave: String, unidadeId: String, data: Date, inicio: Int, fim: Int, proximo: Int,
         reservaId: String? = nil, requestId: String? = nil, deviceId: String? = nil, timeZone: String? = nil) {
        self.chave = chave; self.unidadeId = unidadeId; self.data = data
        self.inicio = inicio; self.fim = fim; self.proximo = proximo
        self.reservaId = reservaId; self.requestId = requestId; self.deviceId = deviceId
        self.timeZone = timeZone
    }
}
