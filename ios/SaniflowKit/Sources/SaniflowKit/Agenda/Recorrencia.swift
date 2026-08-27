import Foundation

/*
 Recorrência contratual da visita técnica.

 Espelho de `core/agenda/Recorrencia.kt`.

 O site promete "recorrência contratual" e "visitas recorrentes". Não é
 conveniência de agenda: o contrato de assessoria diz quantas visitas por mês a
 unidade recebe, e é isso que a consultoria precisa comprovar no fim do período.
 Uma visita esquecida é uma cláusula descumprida.

 As datas são geradas, e não gravadas para sempre. Gerar sob demanda é o que
 permite alterar a periodicidade do contrato sem sair reescrevendo os
 compromissos de dois anos à frente.
 */
public enum Periodicidade: String, CaseIterable, Sendable {
    case semanal, quinzenal, mensal, bimestral, sobDemanda

    public var rotulo: String {
        switch self {
        case .semanal: "Semanal"
        case .quinzenal: "Quinzenal"
        case .mensal: "Mensal"
        case .bimestral: "Bimestral"
        case .sobDemanda: "Sob demanda"
        }
    }

    public var vezesPorMes: Int {
        switch self {
        case .semanal: 4
        case .quinzenal: 2
        case .mensal: 1
        case .bimestral, .sobDemanda: 0
        }
    }
}

/// Dia da semana com o número que o `Calendar` usa: 1 é domingo.
public enum DiaDaSemana: Int, CaseIterable, Sendable {
    case domingo = 1, segunda, terca, quarta, quinta, sexta, sabado

    public var nome: String {
        switch self {
        case .segunda: "segunda"
        case .terca: "terça"
        case .quarta: "quarta"
        case .quinta: "quinta"
        case .sexta: "sexta"
        case .sabado: "sábado"
        case .domingo: "domingo"
        }
    }
}

/// A regra de repetição de um contrato.
///
/// `diaDaSemana` para semanal e quinzenal; `diaDoMes` para mensal e bimestral.
/// Guardar os dois e usar um só, conforme a periodicidade, evita um tipo por
/// variante — e a validação abaixo garante que o campo certo está preenchido.
public struct Recorrencia: Hashable, Sendable {
    public let unidadeId: Id
    public let profissionalId: Id
    public let periodicidade: Periodicidade
    public let diaDaSemana: DiaDaSemana?
    public let diaDoMes: Int?
    public let hora: Int
    public let minuto: Int
    public let duracaoEmMinutos: Int
    public let inicio: Date
    public let fim: Date?

    public init?(
        unidadeId: Id,
        profissionalId: Id,
        periodicidade: Periodicidade,
        diaDaSemana: DiaDaSemana? = nil,
        diaDoMes: Int? = nil,
        hora: Int = 9,
        minuto: Int = 0,
        duracaoEmMinutos: Int = 90,
        inicio: Date,
        fim: Date? = nil
    ) {
        switch periodicidade {
        case .semanal, .quinzenal:
            guard diaDaSemana != nil else { return nil }
        case .mensal, .bimestral:
            guard let dia = diaDoMes, (1...31).contains(dia) else { return nil }
        case .sobDemanda:
            break
        }
        guard duracaoEmMinutos > 0 else { return nil }

        self.unidadeId = unidadeId
        self.profissionalId = profissionalId
        self.periodicidade = periodicidade
        self.diaDaSemana = diaDaSemana
        self.diaDoMes = diaDoMes
        self.hora = hora
        self.minuto = minuto
        self.duracaoEmMinutos = duracaoEmMinutos
        self.inicio = inicio
        self.fim = fim
    }

    /// `Toda quarta, 09:00` / `Dia 15, 09:00`.
    public func rotulo() -> String {
        let horario = String(format: "%02d:%02d", hora, minuto)
        switch periodicidade {
        case .semanal:
            return "Toda \(diaDaSemana!.nome), \(horario)"
        case .quinzenal:
            let nome = diaDaSemana!.nome
            return "\(nome.prefix(1).uppercased() + nome.dropFirst()) sim, \(nome) não, \(horario)"
        case .mensal:
            return "Dia \(diaDoMes!), \(horario)"
        case .bimestral:
            return "Dia \(diaDoMes!) a cada dois meses, \(horario)"
        case .sobDemanda:
            return "Sem recorrência"
        }
    }
}

public enum GeradorDeAgenda {

    /// Teto de segurança: nenhuma janela de projeção precisa de mais que isto.
    public static let maximoDeOcorrencias = 200

    /// Datas previstas dentro de uma janela.
    ///
    /// Devolve datas, e não compromissos: quem decide o que já existe no banco é
    /// o repositório, e gerar objetos aqui obrigaria a inventar identificadores
    /// que depois brigariam com os gravados.
    public static func ocorrencias(
        _ recorrencia: Recorrencia,
        de: Date,
        ate: Date,
        calendario: Calendar = .brasileiro
    ) -> [Date] {
        guard recorrencia.periodicidade != .sobDemanda else { return [] }

        let dia = { (d: Date) in calendario.startOfDay(for: d) }
        let comeco = max(dia(de), dia(recorrencia.inicio))
        let termino = recorrencia.fim.map { min(dia(ate), dia($0)) } ?? dia(ate)
        guard termino >= comeco else { return [] }

        var datas: [Date] = []
        var atual = primeira(recorrencia, aPartirDe: comeco, calendario)

        while atual <= termino, datas.count < maximoDeOcorrencias {
            if atual >= comeco { datas.append(atual) }
            guard let seguinte = proxima(recorrencia, depoisDe: atual, calendario) else { break }
            atual = seguinte
        }

        return datas.compactMap {
            calendario.date(bySettingHour: recorrencia.hora, minute: recorrencia.minuto, second: 0, of: $0)
        }
    }

    /// Compromissos que faltam gravar.
    ///
    /// Compara pela data e hora, não pelo identificador: um compromisso
    /// remarcado dentro da janela conta como cumprido pela recorrência daquele
    /// dia, e gerar outro por cima criaria visita fantasma na agenda de quem já
    /// foi.
    public static func faltando(
        _ recorrencia: Recorrencia,
        jaAgendados: [Compromisso],
        de: Date,
        ate: Date,
        calendario: Calendar = .brasileiro
    ) -> [Date] {
        let ocupadas = Set(
            jaAgendados
                .filter { $0.unidadeId == recorrencia.unidadeId }
                .map { calendario.startOfDay(for: $0.quando) }
        )
        return ocorrencias(recorrencia, de: de, ate: ate, calendario: calendario)
            .filter { !ocupadas.contains(calendario.startOfDay(for: $0)) }
    }

    private static func primeira(
        _ recorrencia: Recorrencia, aPartirDe de: Date, _ calendario: Calendar
    ) -> Date {
        var candidata: Date
        switch recorrencia.periodicidade {
        case .semanal, .quinzenal:
            // Quinzenal conta a partir do início do contrato, não da janela: a
            // semana "sim" precisa ser a mesma independentemente de quando a
            // tela é aberta.
            candidata = proximoDiaDaSemana(
                recorrencia.diaDaSemana!, aPartirDe: calendario.startOfDay(for: recorrencia.inicio), calendario
            )
        case .mensal, .bimestral:
            candidata = noDia(recorrencia, calendario.startOfDay(for: recorrencia.inicio), calendario)
        case .sobDemanda:
            return de
        }

        while candidata < de {
            guard let seguinte = proxima(recorrencia, depoisDe: candidata, calendario) else { break }
            candidata = seguinte
        }
        return candidata
    }

    private static func proxima(
        _ recorrencia: Recorrencia, depoisDe atual: Date, _ calendario: Calendar
    ) -> Date? {
        switch recorrencia.periodicidade {
        case .semanal:
            calendario.date(byAdding: .weekOfYear, value: 1, to: atual)
        case .quinzenal:
            calendario.date(byAdding: .weekOfYear, value: 2, to: atual)
        case .mensal:
            calendario.date(byAdding: .month, value: 1, to: atual).map { noDia(recorrencia, $0, calendario) }
        case .bimestral:
            calendario.date(byAdding: .month, value: 2, to: atual).map { noDia(recorrencia, $0, calendario) }
        case .sobDemanda:
            calendario.date(byAdding: .day, value: 1, to: atual)
        }
    }

    private static func proximoDiaDaSemana(
        _ alvo: DiaDaSemana, aPartirDe de: Date, _ calendario: Calendar
    ) -> Date {
        var candidata = de
        for _ in 0..<7 {
            if calendario.component(.weekday, from: candidata) == alvo.rawValue { return candidata }
            candidata = calendario.date(byAdding: .day, value: 1, to: candidata) ?? candidata
        }
        return candidata
    }

    /// Dia do mês, respeitando meses curtos.
    ///
    /// Contrato marcado para o dia 31 acontece em 28 de fevereiro. Deixar a data
    /// estourar aqui derrubaria a agenda uma vez por ano, em fevereiro, que é o
    /// pior momento para descobrir.
    private static func noDia(
        _ recorrencia: Recorrencia, _ referencia: Date, _ calendario: Calendar
    ) -> Date {
        let ultimoDia = calendario.range(of: .day, in: .month, for: referencia)?.count ?? 28
        let alvo = min(recorrencia.diaDoMes ?? calendario.component(.day, from: referencia), ultimoDia)
        var partes = calendario.dateComponents([.year, .month], from: referencia)
        partes.day = alvo
        return calendario.date(from: partes) ?? referencia
    }
}
