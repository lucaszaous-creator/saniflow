package br.com.saniflow.core.acesso

import br.com.saniflow.core.modelo.Perfil

/**
 * Plano contratado.
 *
 * Os tetos são os que o site vende, e é de lá que eles vêm: a página de planos é
 * o contrato com quem assinou. `ferramentas/conferir-promessas.py` lê os
 * cartões de `site/index.html` e compara com o que está declarado aqui — mexer
 * num teto só no código é recusar no aplicativo uma unidade que a fatura já
 * cobrou, e mexer só no site é o contrário.
 *
 * Quem manda no plano é o servidor. O aplicativo guarda o último valor conhecido
 * porque a cozinha trabalha sem sinal, e não é a hora de descobrir que não dá
 * para cadastrar por causa da rede.
 */
enum class Plano(
    val rotulo: String,
    val maximoDeUnidades: Int?,
    val maximoDeProfissionais: Int?
) {
    ESSENCIAL("Essencial", maximoDeUnidades = 10, maximoDeProfissionais = 1),
    PROFISSIONAL("Profissional", maximoDeUnidades = 60, maximoDeProfissionais = 5),
    REDE("Rede", maximoDeUnidades = null, maximoDeProfissionais = null);

    companion object {
        /**
         * Plano vindo do servidor. Nome desconhecido cai no menor.
         *
         * Errar para cima liberaria cadastro que a assinatura não cobre, e a
         * cobrança viria depois — descobrir o teto na fatura é pior do que
         * descobri-lo na tela.
         */
        fun de(bruto: String?): Plano {
            val chave = bruto?.lowercase()?.filter { it.isLetterOrDigit() }.orEmpty()
            return entries.firstOrNull { it.name.lowercase() == chave } ?: ESSENCIAL
        }
    }
}

/**
 * O quanto do plano já está gasto.
 *
 * A conta mora no núcleo por causa da frase, não do número: a recusa é lida por
 * quem estava tentando crescer, e precisa ser a mesma no iPhone e no Android.
 * Também precisa ser consultada antes de a tela de cadastro abrir — descobrir o
 * teto depois de preencher CNPJ, endereço e responsável é o jeito mais rápido de
 * fazer alguém desistir do produto justamente no dia em que decidiu contratar
 * mais.
 */
data class UsoDoPlano(
    val plano: Plano,
    val unidadesAtivas: Int,
    val profissionaisAtivos: Int
) {
    companion object {
        /**
         * Conta o uso a partir dos perfis da conta.
         *
         * O teto de profissionais conta **assento de nutricionista**, e não
         * login. O site vende "1 profissional, até 10 unidades": o acesso do
         * estabelecimento vem junto com a unidade, senão o plano Essencial
         * estouraria no primeiro cliente que quisesse imprimir a própria
         * etiqueta — que é exatamente a função pela qual ele assinou. O portal
         * do cliente, pela mesma razão, também não ocupa assento: é leitura.
         *
         * A regra fica aqui e não em cada tela porque ela é a mesma conta que o
         * servidor faz para cobrar. Duas contagens diferentes para o mesmo teto
         * é como o aplicativo libera um cadastro que a fatura recusa.
         */
        fun de(plano: Plano, perfisAtivos: List<Perfil>, unidadesAtivas: Int): UsoDoPlano =
            UsoDoPlano(
                plano = plano,
                unidadesAtivas = unidadesAtivas,
                profissionaisAtivos = perfisAtivos.count { it.ocupaAssento }
            )
    }

    val podeCadastrarUnidade: Boolean get() = motivoParaNovaUnidade() == null

    val podeCadastrarProfissional: Boolean get() = motivoParaNovoProfissional() == null

    /** Nulo quando cabe. Quando não cabe, é o que aparece na tela. */
    fun motivoParaNovaUnidade(): String? {
        val teto = plano.maximoDeUnidades ?: return null
        if (unidadesAtivas < teto) return null
        val cabem = contagem(teto, "unidade", "unidades")
        return "O plano ${plano.rotulo} vai até $cabem e você já tem $unidadesAtivas. Mude de plano para incluir outra."
    }

    /** Nulo quando cabe. Quando não cabe, é o que aparece na tela. */
    fun motivoParaNovoProfissional(): String? {
        val teto = plano.maximoDeProfissionais ?: return null
        if (profissionaisAtivos < teto) return null
        val cabem = contagem(teto, "profissional", "profissionais")
        return "O plano ${plano.rotulo} vai até $cabem e você já tem $profissionaisAtivos. Mude de plano para incluir outro."
    }

    /** `7 de 10 unidades` — e só `104 unidades` no plano sem teto. */
    fun rotuloDeUnidades(): String =
        rotuloDeUso(unidadesAtivas, plano.maximoDeUnidades, "unidade", "unidades")

    /** `3 de 5 profissionais` — e só `12 profissionais` no plano sem teto. */
    fun rotuloDeProfissionais(): String =
        rotuloDeUso(profissionaisAtivos, plano.maximoDeProfissionais, "profissional", "profissionais")

    private fun rotuloDeUso(atual: Int, teto: Int?, singular: String, plural: String): String {
        val usados = contagem(atual, singular, plural)
        val cabem = teto?.let { contagem(it, singular, plural) } ?: return usados
        return "$atual de $cabem"
    }

    private fun contagem(quantidade: Int, singular: String, plural: String): String =
        if (quantidade == 1) "1 $singular" else "$quantidade $plural"
}
