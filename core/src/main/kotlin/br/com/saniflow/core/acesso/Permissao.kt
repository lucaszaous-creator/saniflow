package br.com.saniflow.core.acesso

/**
 * Permissões que o aplicativo pede ao sistema.
 *
 * O catálogo está no núcleo por causa do texto, não do código. A frase que
 * explica *por que* uma permissão é pedida aparece em três lugares — na tela de
 * preparo, na caixa do sistema (Android) e no `Info.plist` (iOS) — e é a
 * diferença entre a pessoa conceder ou recusar. Escrita uma vez, ela não
 * diverge; escrita em cada lugar, diverge na primeira revisão.
 *
 * A ordem da enumeração é a ordem em que as permissões são pedidas, e ela não é
 * arbitrária: notificação primeiro porque é a única sem a qual o produto perde
 * a função central, e câmera e localização por último porque são as que mais
 * assustam quando aparecem antes de a pessoa entender para que servem.
 */
enum class PermissaoDoAparelho(
    val titulo: String,
    val porque: String,
    val consequenciaSeRecusada: String,
    val momento: MomentoDoPedido,
    val essencial: Boolean
) {
    NOTIFICACAO(
        titulo = "Avisos de vencimento",
        porque = "É como o aplicativo avisa que um lote vence hoje ou que falta medir uma câmara, com o aplicativo fechado.",
        consequenciaSeRecusada = "Sem os avisos, o vencimento só aparece quando alguém abre o aplicativo.",
        momento = MomentoDoPedido.PREPARO,
        essencial = true
    ),
    BLUETOOTH(
        titulo = "Impressora térmica",
        porque = "Envia a etiqueta direto para a impressora da bancada, sem depender de internet.",
        consequenciaSeRecusada = "A etiqueta continua sendo gerada, mas precisa ser impressa de outro jeito.",
        momento = MomentoDoPedido.PRIMEIRA_IMPRESSAO,
        essencial = false
    ),
    CAMERA(
        titulo = "Foto da não conformidade",
        porque = "Fotografa o que foi encontrado na visita. A foto recebe data, hora e local gravados na imagem.",
        consequenciaSeRecusada = "O item pode ser respondido, mas fica sem evidência anexada ao laudo.",
        momento = MomentoDoPedido.PRIMEIRA_FOTO,
        essencial = false
    ),
    LOCALIZACAO(
        titulo = "Local da vistoria",
        porque = "Grava onde a foto foi tirada, junto com a data e a hora, para comprovar onde a vistoria aconteceu.",
        consequenciaSeRecusada = "A foto continua valendo como evidência, com data e hora, e a trilha registra que o local não estava disponível.",
        momento = MomentoDoPedido.PRIMEIRA_FOTO,
        essencial = false
    );

    companion object {
        /** As pedidas na tela de preparo, logo depois da entrada. */
        val doPreparo: List<PermissaoDoAparelho> =
            entries.filter { it.momento == MomentoDoPedido.PREPARO }

        /** As adiadas até a função ser usada pela primeira vez. */
        val sobDemanda: List<PermissaoDoAparelho> =
            entries.filter { it.momento != MomentoDoPedido.PREPARO }
    }
}

/**
 * Quando a permissão é pedida.
 *
 * Pedir tudo na abertura é a forma mais rápida de perder o acesso à câmera: a
 * pessoa nega em bloco o que não entendeu, e recuperar exige que ela vá aos
 * ajustes do sistema por conta própria.
 */
enum class MomentoDoPedido {
    PREPARO,
    PRIMEIRA_IMPRESSAO,
    PRIMEIRA_FOTO
}

/** Situação de uma permissão, como o aplicativo a enxerga. */
enum class SituacaoDaPermissao(val rotulo: String) {
    CONCEDIDA("Concedida"),
    NAO_PEDIDA("Ainda não pedida"),
    RECUSADA("Recusada"),
    /** Recusada de forma que só os ajustes do sistema revertem. */
    BLOQUEADA("Bloqueada nos ajustes");

    val podePedirDeNovo: Boolean get() = this == NAO_PEDIDA || this == RECUSADA
}

/**
 * Resumo do preparo, exibido na tela.
 *
 * `podeSeguir` é verdadeiro mesmo com permissão essencial recusada: travar a
 * entrada de quem negou a notificação transformaria uma escolha em um bloqueio,
 * e a pessoa ainda tem uma cozinha para tocar. O aplicativo insiste com um aviso
 * na tela inicial, não com uma porta fechada.
 */
data class ResumoDoPreparo(
    val situacoes: Map<PermissaoDoAparelho, SituacaoDaPermissao>
) {
    val pendentes: List<PermissaoDoAparelho>
        get() = PermissaoDoAparelho.doPreparo
            .filter { situacoes[it] != SituacaoDaPermissao.CONCEDIDA }

    val essenciaisRecusadas: List<PermissaoDoAparelho>
        get() = pendentes.filter { it.essencial && situacoes[it] != SituacaoDaPermissao.NAO_PEDIDA }

    val concluido: Boolean get() = pendentes.isEmpty()

    val podeSeguir: Boolean get() = true
}
