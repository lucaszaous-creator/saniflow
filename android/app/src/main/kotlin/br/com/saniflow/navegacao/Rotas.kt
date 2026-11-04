package br.com.saniflow.navegacao

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil

/**
 * Rotas do aplicativo.
 *
 * Rotas nativas, refletidas nas prévias comerciais do site. Ficam declaradas
 * como objeto e não como texto solto porque a notificação, o QR da etiqueta e o link do relatório
 * abrem telas específicas — três origens externas que precisam concordar com a
 * navegação interna.
 */
object Rotas {

    const val INICIO = "inicio"
    const val NOVA_ETIQUETA = "nova-etiqueta"
    const val NOVO_LOTE = "novo-lote"
    /** Etiquetar: vários produtos, um lote cada, e as etiquetas de uma vez (aba Produção). */
    const val ETIQUETAR = "etiquetar"
    const val VALIDADES = "validades"
    const val TEMPERATURAS = "temperaturas"
    const val VISITAS = "visitas"
    const val AGENDA = "agenda"
    const val FICHAS = "fichas"
    const val INSUMOS = "insumos"
    const val IMPRESSORAS = "impressoras"
    const val DOCUMENTOS = "documentos"
    const val EQUIPE = "equipe"
    const val PERDAS = "perdas"
    const val PLANO_DE_ACAO = "plano-de-acao"
    const val MINHA_CONTA = "minha-conta"
    const val MAIS = "mais"
    const val LEGISLACAO = "legislacao"
    const val FORNECEDORES = "fornecedores"
    const val TREINAMENTOS = "treinamentos"
    const val MURAL = "mural"
    /** Plano APPCC da unidade ativa (item 16), só leitura no app. */
    const val PLANO_APPCC = "plano-appcc"
    /** Matriz de alérgenos da unidade ativa (G11), só leitura e sem rede. */
    const val ALERGENOS = "alergenos"
    /** Manual de Boas Práticas e POPs da unidade ativa (G3), só leitura no app. */
    const val MANUAL_E_POPS = "manual-e-pops"
    /** Ocorrências e reclamações (G8): registrar, acompanhar e, para a gestão, investigar e encerrar. */
    const val OCORRENCIAS = "ocorrencias"
    /** Recolhimento (item 15): do insumo aos lotes; `loteId` opcional abre a partir de um lote. */
    const val RECOLHIMENTO = "recolhimento"
    const val RECOLHIMENTO_COM_LOTE = "recolhimento?loteId={loteId}"
    fun recolhimento(loteId: Id? = null) = if (loteId == null) RECOLHIMENTO else "$RECOLHIMENTO?loteId=${loteId.valor}"

    /**
     * Plano de ação com filtro opcional de atrasadas.
     *
     * `plano-de-acao` sozinho continua abrindo a tela: o argumento é de consulta e
     * tem padrão, então os links e a aba antigos não mudam.
     */
    const val ARG_ATRASADAS = "atrasadas"
    const val PLANO_DE_ACAO_COM_FILTRO = "$PLANO_DE_ACAO?$ARG_ATRASADAS={$ARG_ATRASADAS}"
    fun planoDeAcao(soAtrasadas: Boolean) = if (soAtrasadas) "$PLANO_DE_ACAO?$ARG_ATRASADAS=true" else PLANO_DE_ACAO

    // ── Acesso e cadastro ─────────────────────────────────────────────────
    const val ENTRADA = "entrada"
    const val PREPARO = "preparo"
    const val ESCOLHA_DE_UNIDADE = "unidade"
    const val PRODUTOS = "produtos"
    const val NOVO_PRODUTO = "produto/novo"
    const val NOVO_INSUMO = "insumo/novo"
    const val NOVA_FICHA = "ficha/nova"

    const val ARG_TRABALHO = "trabalhoId"
    const val ARG_LOTE = "loteId"
    const val ARG_VISITA = "visitaId"
    const val ARG_ITEM = "itemId"
    const val ARG_FICHA = "fichaId"
    const val ARG_RESFRIAMENTO = "resfriamentoId"
    const val ARG_PRODUTO = "produtoId"
    const val ARG_INSUMO = "insumoId"

    const val FILA_DE_IMPRESSAO = "impressao/{$ARG_TRABALHO}"
    const val RASTREIO = "rastreio/{$ARG_LOTE}"
    const val CHECKLIST = "checklist/{$ARG_VISITA}"
    const val ITEM_DO_ROTEIRO = "item/{$ARG_VISITA}/{$ARG_ITEM}"
    const val APONTAMENTO = "apontamento/{$ARG_VISITA}/{$ARG_ITEM}"
    const val ENCERRAMENTO = "encerramento/{$ARG_VISITA}"
    const val FICHA = "ficha/{$ARG_FICHA}"
    const val ROTULO = "rotulo/{$ARG_FICHA}"
    const val RESFRIAMENTO = "resfriamento/{$ARG_RESFRIAMENTO}"
    /*
     * `produto/editar/{id}` e não `produto/{id}`: o segundo casaria com
     * `produto/novo`, tratando a palavra "novo" como identificador e abrindo a
     * edição de um produto que não existe.
     */
    const val EDITAR_PRODUTO = "produto/editar/{$ARG_PRODUTO}"
    const val EDITAR_INSUMO = "insumo/editar/{$ARG_INSUMO}"
    const val NOVA_VERSAO_FICHA = "ficha/nova-versao/{$ARG_FICHA}"

    // ── Modelos de visita e novas criações ───────────────────────────────
    const val MODELOS = "modelos"
    const val EQUIPAMENTOS = "equipamentos"
    const val NOVO_DOCUMENTO = "documento/novo"
    const val ARG_ROTEIRO = "roteiroId"
    const val ARG_MODO = "modo"
    const val ARG_COMPROMISSO = "compromissoId"
    const val ARG_EQUIPAMENTO = "equipamentoId"
    /** `novo` no lugar do id cria; qualquer outro valor edita. Mesmo cuidado de `produto/editar`. */
    const val NENHUM = "novo"
    const val MODELO = "modelo/ver/{$ARG_ROTEIRO}"
    const val EDITOR_DE_MODELO = "modelo/editor/{$ARG_MODO}/{$ARG_ROTEIRO}"
    const val COMPROMISSO = "agenda/compromisso/{$ARG_COMPROMISSO}"
    const val EQUIPAMENTO = "equipamento/{$ARG_EQUIPAMENTO}"
    /** Manutenção, chamados e calibração de um equipamento (G9). */
    const val MANUTENCAO = "manutencao/{$ARG_EQUIPAMENTO}"

    fun modelo(id: Id) = "modelo/ver/${id.valor}"
    fun editorDeModelo(modo: String, id: Id?) = "modelo/editor/$modo/${id?.valor ?: NENHUM}"
    fun compromisso(id: Id?) = "agenda/compromisso/${id?.valor ?: NENHUM}"
    fun equipamento(id: Id?) = "equipamento/${id?.valor ?: NENHUM}"
    fun manutencao(id: Id) = "manutencao/${id.valor}"

    /** Argumento opcional de rota: `novo` vira `null`. */
    fun idOpcional(argumento: String?): Id? = argumento?.takeIf { it.isNotBlank() && it != NENHUM }?.let(::Id)

    fun filaDeImpressao(trabalhoId: Id) = "impressao/${trabalhoId.valor}"
    fun rastreio(loteId: Id) = "rastreio/${loteId.valor}"
    fun checklist(visitaId: Id) = "checklist/${visitaId.valor}"
    fun itemDoRoteiro(visitaId: Id, itemId: Id) = "item/${visitaId.valor}/${itemId.valor}"
    fun apontamento(visitaId: Id, itemId: Id?) = "apontamento/${visitaId.valor}/${itemId?.valor ?: "geral"}"
    fun encerramento(visitaId: Id) = "encerramento/${visitaId.valor}"
    fun ficha(fichaId: Id) = "ficha/${fichaId.valor}"
    fun novaVersaoDaFicha(fichaId: Id) = "ficha/nova-versao/${fichaId.valor}"
    fun rotulo(fichaId: Id) = "rotulo/${fichaId.valor}"
    fun resfriamento(id: Id) = "resfriamento/${id.valor}"
    fun editarProduto(id: Id) = "produto/editar/${id.valor}"
    fun editarInsumo(id: Id) = "insumo/editar/${id.valor}"

    /** Item "geral" quer dizer apontamento fora de item do roteiro. */
    fun itemDeApontamento(argumento: String?): Id? =
        argumento?.takeIf { it.isNotBlank() && it != "geral" }?.let(::Id)

    /**
     * As cinco abas da prévia do site e do iOS, na ordem que `conferir-telas.py`
     * cobra das três superfícies.
     *
     * No Android a barra agora é por perfil ([abasDe]): a cozinha usa esta lista
     * com «Mais» no lugar de «Visitas», e a responsável técnica navega por agenda,
     * visitas e ações. Quando o iOS e a prévia seguirem, esta lista e o
     * conferidor mudam juntos.
     */
    val abas = listOf(
        Aba(INICIO, "Início"),
        Aba(ETIQUETAR, "Produção"),
        Aba(VALIDADES, "Validades"),
        Aba(TEMPERATURAS, "Temperaturas"),
        Aba(VISITAS, "Visitas")
    )

    /** Equipe da cozinha: produção, validades e temperatura, como antes, e Mais. */
    val abasDaCozinha: List<Aba> = abas.filter { it.rota != VISITAS } + Aba(rota = MAIS, titulo = "Mais")

    /** Responsável técnica e nutricionista: o dia, a agenda, as visitas e as ações. */
    val abasDeCampo: List<Aba> = listOf(
        Aba(rota = INICIO, titulo = "Início"),
        Aba(rota = AGENDA, titulo = "Agenda"),
        Aba(rota = VISITAS, titulo = "Visitas"),
        Aba(rota = PLANO_DE_ACAO, titulo = "Ações"),
        Aba(rota = MAIS, titulo = "Mais")
    )

    fun abasDe(perfil: Perfil): List<Aba> = if (perfil.conduzVisita) abasDeCampo else abasDaCozinha

    /** A rota sem os argumentos de consulta: `plano-de-acao?atrasadas={…}` vira `plano-de-acao`. */
    fun semConsulta(rota: String?): String? = rota?.substringBefore('?')

    data class Aba(val rota: String, val titulo: String)

    /**
     * Rotas que existem antes de haver sessão.
     *
     * A notificação de validade e o QR da etiqueta podem chegar com o aplicativo
     * trancado. Abrir a tela de rastreio nesse estado mostraria uma lista vazia e
     * pareceria defeito — a rota externa espera a entrada e é retomada depois.
     */
    val anterioresAEntrada = setOf(ENTRADA, PREPARO, ESCOLHA_DE_UNIDADE)

    /** Links legados não retomam emissão, pareamento ou fila de impressão. */
    fun rotaOperacional(rota: String): String = when {
        rota == NOVA_ETIQUETA || rota.startsWith("impressao/") -> INICIO
        else -> rota
    }
}
