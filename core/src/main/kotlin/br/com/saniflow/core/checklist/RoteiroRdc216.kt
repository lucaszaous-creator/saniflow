package br.com.saniflow.core.checklist

import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.SituacaoDoRoteiro

/**
 * Roteiro de visita baseado na RDC nº 216/2004 da ANVISA.
 *
 * Os blocos seguem a estrutura do regulamento. O texto de cada item foi escrito
 * para ser lido em campo, no celular, com luva — não é transcrição literal do
 * ato normativo e não substitui a leitura dele.
 *
 * A unidade pode duplicar este roteiro e ajustar itens: roteiro municipal, roteiro
 * de escola, roteiro de hospital. A cópia guarda a versão de origem para que dois
 * relatórios de épocas diferentes continuem comparáveis.
 */
object RoteiroRdc216 {

    const val NOME = "Boas práticas · RDC 216/2004"

    private fun item(
        ordem: Int,
        bloco: String,
        titulo: String,
        texto: String,
        gravidade: Gravidade = Gravidade.MEDIA,
        permiteNaoSeAplica: Boolean = true
    ) = ItemDeRoteiro(
        id = Id("rdc216-%02d".format(ordem)),
        ordem = ordem,
        bloco = bloco,
        titulo = titulo,
        texto = texto,
        gravidadePadrao = gravidade,
        normaReferencia = "RDC 216/2004",
        permiteNaoSeAplica = permiteNaoSeAplica
    )

    private const val B1 = "Edificação e instalações"
    private const val B2 = "Higienização"
    private const val B3 = "Controle de pragas"
    private const val B4 = "Abastecimento de água"
    private const val B5 = "Resíduos"
    private const val B6 = "Manipuladores"
    private const val B7 = "Matérias-primas e embalagens"
    private const val B8 = "Preparação do alimento"
    private const val B9 = "Armazenamento e transporte"
    private const val B10 = "Exposição ao consumo"
    private const val B11 = "Documentação e registro"
    private const val B12 = "Responsabilidade técnica"

    val itens: List<ItemDeRoteiro> = listOf(
        item(1, B1, "Piso, parede e teto",
            "Piso, parede e teto estão íntegros, laváveis, sem infiltração, bolor, descascamento ou trinca."),
        item(2, B1, "Iluminação e luminárias",
            "A iluminação é adequada à atividade e as luminárias sobre a área de manipulação são protegidas contra explosão e queda acidental."),
        item(3, B1, "Ventilação e fluxo de ar",
            "A ventilação garante conforto térmico e o fluxo de ar não incide diretamente sobre o alimento. Equipamentos de climatização recebem manutenção com registro.",
            Gravidade.MEDIA),
        item(4, B1, "Lavatório exclusivo para mãos",
            "Existe lavatório exclusivo para higiene das mãos na área de manipulação, em posição estratégica, com sabonete líquido, antisséptico, papel-toalha não reciclado e lixeira sem contato manual.",
            Gravidade.ALTA),

        item(5, B2, "Frequência e procedimento de higienização",
            "As instalações, os equipamentos, os móveis e os utensílios são higienizados na frequência definida no POP, e o procedimento está descrito e disponível."),
        item(6, B2, "Produtos saneantes regularizados",
            "Os produtos saneantes são regularizados pelo Ministério da Saúde, estão identificados e guardados fora da área de manipulação.",
            Gravidade.ALTA),
        item(7, B2, "Higienização de hortifrúti",
            "A higienização de frutas, legumes e verduras segue procedimento com produto e tempo de contato definidos, com registro do preparo da solução."),
        item(8, B2, "Bancadas e superfícies de contato",
            "Bancadas, tábuas e superfícies em contato direto com o alimento estão íntegras, sem ranhura profunda, e são higienizadas entre preparações."),

        item(9, B3, "Ausência de vetores e pragas",
            "Não há vestígio de praga ou vetor na área de manipulação, no estoque ou na área de resíduos."),
        item(10, B3, "Barreiras físicas",
            "Portas, janelas e aberturas contam com barreira contra a entrada de vetores: telas milimetradas removíveis e portas com fechamento automático."),
        item(11, B3, "Laudo de controle integrado",
            "O controle químico, quando aplicado, foi executado por empresa especializada e o comprovante está disponível e dentro da validade.",
            Gravidade.ALTA),
        item(12, B3, "Armazenamento de produtos de controle",
            "Produtos de controle de pragas são armazenados fora da área de alimento, identificados e sob controle."),

        item(13, B4, "Potabilidade da água",
            "Deve ser utilizada somente água potável na manipulação de alimentos. Quando houver solução alternativa de abastecimento, a potabilidade deve ser atestada semestralmente por laudo laboratorial.",
            Gravidade.ALTA, permiteNaoSeAplica = false),
        item(14, B4, "Limpeza do reservatório",
            "O reservatório de água está íntegro, tampado e com registro de higienização em intervalo não superior a seis meses.",
            Gravidade.ALTA),
        item(15, B4, "Gelo e vapor",
            "O gelo e o vapor em contato com o alimento ou com superfície de contato são produzidos a partir de água potável e mantidos protegidos."),
        item(16, B4, "Encanamento e refluxo",
            "A rede hidráulica não apresenta vazamento e não há risco de refluxo de esgoto para a área de manipulação."),

        item(17, B5, "Coletores na área de manipulação",
            "Os coletores de resíduos são identificados, íntegros, de fácil higienização e dotados de tampa com acionamento não manual."),
        item(18, B5, "Retirada da área",
            "Os resíduos são retirados da área de manipulação com a frequência necessária e não retornam a ela."),
        item(19, B5, "Área externa de resíduos",
            "A área de armazenamento externo de resíduos é isolada da área de manipulação e mantida higienizada."),
        item(20, B5, "Óleo saturado",
            "O descarte de óleo saturado segue procedimento definido, com comprovante de destinação."),

        item(21, B6, "Uniforme e conservação",
            "Os manipuladores usam uniforme compatível, limpo, trocado diariamente e de uso exclusivo na área de manipulação.",
            Gravidade.ALTA),
        item(22, B6, "Higiene pessoal",
            "Unhas curtas e sem esmalte, cabelo protegido, ausência de adornos, barba feita ou protegida.",
            Gravidade.ALTA),
        item(23, B6, "Higienização das mãos",
            "A higienização das mãos ocorre na entrada, a cada troca de atividade e após qualquer contaminação. O cartaz de procedimento está afixado no lavatório."),
        item(24, B6, "Capacitação e afastamento",
            "Há registro de capacitação periódica em higiene e doenças transmitidas por alimento, e manipulador com lesão ou sintoma é afastado da manipulação.",
            Gravidade.ALTA),

        item(25, B7, "Recebimento e inspeção",
            "As matérias-primas são inspecionadas no recebimento quanto a integridade, rotulagem, temperatura e prazo, com registro."),
        item(26, B7, "Rotulagem do fornecedor",
            "Os produtos recebidos têm rótulo íntegro, com identificação do fabricante e registro no órgão competente quando exigido."),
        item(27, B7, "Embalagens",
            "As embalagens são próprias para o contato com alimento, estão íntegras e são armazenadas protegidas."),
        item(28, B7, "Descarte no recebimento",
            "Matéria-prima reprovada no recebimento é identificada e devolvida ou descartada, sem entrar no estoque."),

        item(29, B8, "Temperatura de cocção",
            "A cocção atinge, no centro geométrico, temperatura e tempo suficientes para a segurança do alimento, com registro da aferição.",
            Gravidade.ALTA),
        item(30, B8, "Resfriamento pós-cocção",
            "O alimento preparado que não é consumido de imediato é resfriado dentro do tempo e da temperatura definidos no manual, com registro da curva.",
            Gravidade.ALTA),
        item(31, B8, "Descongelamento",
            "O descongelamento é conduzido sob refrigeração ou em forno de micro-ondas, nunca em temperatura ambiente, e o produto descongelado não é recongelado.",
            Gravidade.ALTA),
        item(32, B8, "Contaminação cruzada",
            "O fluxo de produção evita cruzamento entre cru e pronto, e utensílios e superfícies são distintos ou higienizados entre etapas.",
            Gravidade.ALTA),

        item(33, B9, "Identificação do manipulado",
            "Todo alimento preparado e conservado está identificado com designação, data de manipulação, prazo de validade e responsável.",
            Gravidade.ALTA, permiteNaoSeAplica = false),
        item(34, B9, "Temperatura de conservação",
            "As câmaras, os freezers e as geladeiras operam dentro da faixa definida, com registro de medição na frequência do POP.",
            Gravidade.ALTA),
        item(35, B9, "Organização do estoque",
            "O estoque respeita a ordem de saída por validade, com produtos afastados do piso e da parede e sem contato com material de limpeza."),
        item(36, B9, "Transporte do preparado",
            "O transporte do alimento preparado mantém a temperatura e a proteção, com veículo e caixa higienizados e identificados."),

        item(37, B10, "Temperatura no balcão",
            "O alimento exposto ao consumo mantém a temperatura definida durante todo o período de exposição, com medição registrada.",
            Gravidade.ALTA),
        item(38, B10, "Proteção do balcão",
            "O balcão de distribuição tem barreira de proteção que impede a contaminação pelo consumidor."),
        item(39, B10, "Utensílios de servir",
            "Os utensílios de servir são trocados na frequência definida e mantidos protegidos entre os usos."),
        item(40, B10, "Sobra e reaproveitamento",
            "A sobra limpa e a sobra suja são tratadas conforme o manual, e não há reaproveitamento de alimento exposto ao consumo.",
            Gravidade.ALTA),

        item(41, B11, "Manual de boas práticas",
            "O manual de boas práticas está disponível, atualizado e acessível aos funcionários.",
            Gravidade.ALTA, permiteNaoSeAplica = false),
        item(42, B11, "POP obrigatórios",
            "Os procedimentos operacionais padronizados exigidos estão redigidos, aprovados, datados e acessíveis.",
            Gravidade.ALTA, permiteNaoSeAplica = false),
        item(43, B11, "Registros preenchidos",
            "Os registros previstos nos POP estão preenchidos, assinados e arquivados pelo período definido."),
        item(44, B11, "Amostra de referência",
            "A amostra de referência das preparações é coletada, identificada e mantida pelo período definido no manual."),

        item(45, B12, "Responsável identificado",
            "Há responsável pelas atividades de manipulação identificado e presente ou formalmente designado.",
            Gravidade.ALTA, permiteNaoSeAplica = false),
        item(46, B12, "Comprovação de capacitação do responsável",
            "O responsável comprova capacitação em boas práticas e nos POP adotados pelo estabelecimento."),
        item(47, B12, "Plano de ação da visita anterior",
            "As não conformidades da visita anterior foram tratadas dentro do prazo, com evidência anexada."),
        item(48, B12, "Alvará e licenças",
            "O alvará sanitário e as licenças exigidas estão vigentes e disponíveis para apresentação.",
            Gravidade.ALTA)
    )

    fun roteiro(segmento: Segmento? = null): Roteiro = Roteiro(
        id = Id(ID),
        nome = NOME,
        segmento = segmento,
        versao = 1,
        itens = itens,
        situacao = SituacaoDoRoteiro.PUBLICADO,
        doSistema = true
    )

    const val ID = "roteiro-rdc216"

}
