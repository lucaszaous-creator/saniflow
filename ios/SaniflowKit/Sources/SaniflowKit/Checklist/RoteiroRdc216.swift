import Foundation

/// Roteiro de visita baseado na RDC nº 216/2004 da ANVISA.
///
/// Os blocos seguem a estrutura do regulamento. O texto de cada item foi escrito
/// para ser lido em campo, no celular, com luva — não é transcrição literal do
/// ato normativo e não substitui a leitura dele.
///
/// Este arquivo é gerado a partir de `core/.../RoteiroRdc216.kt` para que as duas
/// plataformas apliquem exatamente o mesmo roteiro. Alterar um item aqui sem
/// alterar lá faria a mesma unidade receber scores diferentes conforme o aparelho
/// da profissional — e comparar visitas deixaria de fazer sentido.
public enum RoteiroRdc216 {

    public static let nome = "Boas práticas · RDC 216/2004"

    private static let b1 = "Edificação e instalações"
    private static let b2 = "Higienização"
    private static let b3 = "Controle de pragas"
    private static let b4 = "Abastecimento de água"
    private static let b5 = "Resíduos"
    private static let b6 = "Manipuladores"
    private static let b7 = "Matérias-primas e embalagens"
    private static let b8 = "Preparação do alimento"
    private static let b9 = "Armazenamento e transporte"
    private static let b10 = "Exposição ao consumo"
    private static let b11 = "Documentação e registro"
    private static let b12 = "Responsabilidade técnica"

    private static func item(
        _ ordem: Int,
        _ bloco: String,
        _ titulo: String,
        _ texto: String,
        _ gravidade: Gravidade = .media,
        permiteNaoSeAplica: Bool = true
    ) -> ItemDeRoteiro {
        ItemDeRoteiro(
            id: Id(String(format: "rdc216-%02d", ordem)),
            ordem: ordem,
            bloco: bloco,
            titulo: titulo,
            texto: texto,
            gravidadePadrao: gravidade,
            normaReferencia: "RDC 216/2004",
            permiteNaoSeAplica: permiteNaoSeAplica
        )
    }

    public static let itens: [ItemDeRoteiro] = [
        item(
            1, b1,
            "Piso, parede e teto",
            "Piso, parede e teto estão íntegros, laváveis, sem infiltração, bolor, descascamento ou trinca."
        ),
        item(
            2, b1,
            "Iluminação e luminárias",
            "A iluminação é adequada à atividade e as luminárias sobre a área de manipulação são protegidas contra explosão e queda acidental."
        ),
        item(
            3, b1,
            "Ventilação e fluxo de ar",
            "A ventilação garante conforto térmico e o fluxo de ar não incide diretamente sobre o alimento. Equipamentos de climatização recebem manutenção com registro."
        ),
        item(
            4, b1,
            "Lavatório exclusivo para mãos",
            "Existe lavatório exclusivo para higiene das mãos na área de manipulação, em posição estratégica, com sabonete líquido, antisséptico, papel-toalha não reciclado e lixeira sem contato manual.", .alta
        ),
        item(
            5, b2,
            "Frequência e procedimento de higienização",
            "As instalações, os equipamentos, os móveis e os utensílios são higienizados na frequência definida no POP, e o procedimento está descrito e disponível."
        ),
        item(
            6, b2,
            "Produtos saneantes regularizados",
            "Os produtos saneantes são regularizados pelo Ministério da Saúde, estão identificados e guardados fora da área de manipulação.", .alta
        ),
        item(
            7, b2,
            "Higienização de hortifrúti",
            "A higienização de frutas, legumes e verduras segue procedimento com produto e tempo de contato definidos, com registro do preparo da solução."
        ),
        item(
            8, b2,
            "Bancadas e superfícies de contato",
            "Bancadas, tábuas e superfícies em contato direto com o alimento estão íntegras, sem ranhura profunda, e são higienizadas entre preparações."
        ),
        item(
            9, b3,
            "Ausência de vetores e pragas",
            "Não há vestígio de praga ou vetor na área de manipulação, no estoque ou na área de resíduos."
        ),
        item(
            10, b3,
            "Barreiras físicas",
            "Portas, janelas e aberturas contam com barreira contra a entrada de vetores: telas milimetradas removíveis e portas com fechamento automático."
        ),
        item(
            11, b3,
            "Laudo de controle integrado",
            "O controle químico, quando aplicado, foi executado por empresa especializada e o comprovante está disponível e dentro da validade.", .alta
        ),
        item(
            12, b3,
            "Armazenamento de produtos de controle",
            "Produtos de controle de pragas são armazenados fora da área de alimento, identificados e sob controle."
        ),
        item(
            13, b4,
            "Potabilidade da água",
            "Deve ser utilizada somente água potável na manipulação de alimentos. Quando houver solução alternativa de abastecimento, a potabilidade deve ser atestada semestralmente por laudo laboratorial.", .alta, permiteNaoSeAplica: false
        ),
        item(
            14, b4,
            "Limpeza do reservatório",
            "O reservatório de água está íntegro, tampado e com registro de higienização em intervalo não superior a seis meses.", .alta
        ),
        item(
            15, b4,
            "Gelo e vapor",
            "O gelo e o vapor em contato com o alimento ou com superfície de contato são produzidos a partir de água potável e mantidos protegidos."
        ),
        item(
            16, b4,
            "Encanamento e refluxo",
            "A rede hidráulica não apresenta vazamento e não há risco de refluxo de esgoto para a área de manipulação."
        ),
        item(
            17, b5,
            "Coletores na área de manipulação",
            "Os coletores de resíduos são identificados, íntegros, de fácil higienização e dotados de tampa com acionamento não manual."
        ),
        item(
            18, b5,
            "Retirada da área",
            "Os resíduos são retirados da área de manipulação com a frequência necessária e não retornam a ela."
        ),
        item(
            19, b5,
            "Área externa de resíduos",
            "A área de armazenamento externo de resíduos é isolada da área de manipulação e mantida higienizada."
        ),
        item(
            20, b5,
            "Óleo saturado",
            "O descarte de óleo saturado segue procedimento definido, com comprovante de destinação."
        ),
        item(
            21, b6,
            "Uniforme e conservação",
            "Os manipuladores usam uniforme compatível, limpo, trocado diariamente e de uso exclusivo na área de manipulação.", .alta
        ),
        item(
            22, b6,
            "Higiene pessoal",
            "Unhas curtas e sem esmalte, cabelo protegido, ausência de adornos, barba feita ou protegida.", .alta
        ),
        item(
            23, b6,
            "Higienização das mãos",
            "A higienização das mãos ocorre na entrada, a cada troca de atividade e após qualquer contaminação. O cartaz de procedimento está afixado no lavatório."
        ),
        item(
            24, b6,
            "Capacitação e afastamento",
            "Há registro de capacitação periódica em higiene e doenças transmitidas por alimento, e manipulador com lesão ou sintoma é afastado da manipulação.", .alta
        ),
        item(
            25, b7,
            "Recebimento e inspeção",
            "As matérias-primas são inspecionadas no recebimento quanto a integridade, rotulagem, temperatura e prazo, com registro."
        ),
        item(
            26, b7,
            "Rotulagem do fornecedor",
            "Os produtos recebidos têm rótulo íntegro, com identificação do fabricante e registro no órgão competente quando exigido."
        ),
        item(
            27, b7,
            "Embalagens",
            "As embalagens são próprias para o contato com alimento, estão íntegras e são armazenadas protegidas."
        ),
        item(
            28, b7,
            "Descarte no recebimento",
            "Matéria-prima reprovada no recebimento é identificada e devolvida ou descartada, sem entrar no estoque."
        ),
        item(
            29, b8,
            "Temperatura de cocção",
            "A cocção atinge, no centro geométrico, temperatura e tempo suficientes para a segurança do alimento, com registro da aferição.", .alta
        ),
        item(
            30, b8,
            "Resfriamento pós-cocção",
            "O alimento preparado que não é consumido de imediato é resfriado dentro do tempo e da temperatura definidos no manual, com registro da curva.", .alta
        ),
        item(
            31, b8,
            "Descongelamento",
            "O descongelamento é conduzido sob refrigeração ou em forno de micro-ondas, nunca em temperatura ambiente, e o produto descongelado não é recongelado.", .alta
        ),
        item(
            32, b8,
            "Contaminação cruzada",
            "O fluxo de produção evita cruzamento entre cru e pronto, e utensílios e superfícies são distintos ou higienizados entre etapas.", .alta
        ),
        item(
            33, b9,
            "Identificação do manipulado",
            "Todo alimento preparado e conservado está identificado com designação, data de manipulação, prazo de validade e responsável.", .alta, permiteNaoSeAplica: false
        ),
        item(
            34, b9,
            "Temperatura de conservação",
            "As câmaras, os freezers e as geladeiras operam dentro da faixa definida, com registro de medição na frequência do POP.", .alta
        ),
        item(
            35, b9,
            "Organização do estoque",
            "O estoque respeita a ordem de saída por validade, com produtos afastados do piso e da parede e sem contato com material de limpeza."
        ),
        item(
            36, b9,
            "Transporte do preparado",
            "O transporte do alimento preparado mantém a temperatura e a proteção, com veículo e caixa higienizados e identificados."
        ),
        item(
            37, b10,
            "Temperatura no balcão",
            "O alimento exposto ao consumo mantém a temperatura definida durante todo o período de exposição, com medição registrada.", .alta
        ),
        item(
            38, b10,
            "Proteção do balcão",
            "O balcão de distribuição tem barreira de proteção que impede a contaminação pelo consumidor."
        ),
        item(
            39, b10,
            "Utensílios de servir",
            "Os utensílios de servir são trocados na frequência definida e mantidos protegidos entre os usos."
        ),
        item(
            40, b10,
            "Sobra e reaproveitamento",
            "A sobra limpa e a sobra suja são tratadas conforme o manual, e não há reaproveitamento de alimento exposto ao consumo.", .alta
        ),
        item(
            41, b11,
            "Manual de boas práticas",
            "O manual de boas práticas está disponível, atualizado e acessível aos funcionários.", .alta, permiteNaoSeAplica: false
        ),
        item(
            42, b11,
            "POP obrigatórios",
            "Os procedimentos operacionais padronizados exigidos estão redigidos, aprovados, datados e acessíveis.", .alta, permiteNaoSeAplica: false
        ),
        item(
            43, b11,
            "Registros preenchidos",
            "Os registros previstos nos POP estão preenchidos, assinados e arquivados pelo período definido."
        ),
        item(
            44, b11,
            "Amostra de referência",
            "A amostra de referência das preparações é coletada, identificada e mantida pelo período definido no manual."
        ),
        item(
            45, b12,
            "Responsável identificado",
            "Há responsável pelas atividades de manipulação identificado e presente ou formalmente designado.", .alta, permiteNaoSeAplica: false
        ),
        item(
            46, b12,
            "Comprovação de capacitação do responsável",
            "O responsável comprova capacitação em boas práticas e nos POP adotados pelo estabelecimento."
        ),
        item(
            47, b12,
            "Plano de ação da visita anterior",
            "As não conformidades da visita anterior foram tratadas dentro do prazo, com evidência anexada."
        ),
        item(
            48, b12,
            "Alvará e licenças",
            "O alvará sanitário e as licenças exigidas estão vigentes e disponíveis para apresentação.", .alta
        )
    ]

    public static func roteiro(segmento: Segmento? = nil) -> Roteiro {
        Roteiro(
            id: Id(id),
            nome: nome,
            segmento: segmento,
            versao: 1,
            itens: itens,
            situacao: .publicado,
            doSistema: true
        )
    }

    public static let id = "roteiro-rdc216"
}
