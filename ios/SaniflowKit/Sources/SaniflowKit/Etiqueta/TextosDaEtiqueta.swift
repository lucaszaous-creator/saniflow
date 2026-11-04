import Foundation

/// Frases da pré-visualização da etiqueta.
///
/// Espelho de `core/.../etiqueta/TextosDaEtiqueta.kt`, caso a caso.
/// `conferir-espelho.py` e `conferir-etiqueta.py` falham se uma das duas mudar
/// sozinha — a etiqueta é onde uma frase divergente vira duas etiquetas
/// contraditórias para o mesmo lote.
///
/// Cada frase fica em um literal só, na mesma linha do `=`: é o formato que o
/// conferidor compara valor a valor.
public enum TextosDaEtiqueta {

    public static let titulo = "Etiqueta"
    public static let subtitulo = "Conferência antes de imprimir"

    public static let seloPronta = "pronta"
    public static let seloIncompleta = "incompleta"

    public static let rotuloPrevia = "Pré-visualização"
    public static let rotuloCampos = "Campos obrigatórios"

    public static let cabecalho = "BOPRA"
    public static let rotuloManipulacao = "MANIPULAÇÃO"
    public static let rotuloValidade = "VALIDADE"
    public static let rotuloConservacao = "CONSERVAÇÃO"
    public static let rotuloLote = "LOTE"
    public static let rotuloQuantidade = "QUANTIDADE"
    public static let rotuloResponsavel = "RESPONSÁVEL"

    /// Congelado e descongelamento: a primeira data e a validade mudam de nome, e entra o aviso.
    public static let rotuloCongeladoEm = "CONGELADO EM"
    public static let rotuloInicioDescongelamento = "INÍCIO DESCONG."
    public static let rotuloConsumirAte = "CONSUMIR ATÉ"
    public static let rotuloAposDescongelar = "APÓS DESCONG."
    public static let rotuloAtencao = "ATENÇÃO"
    public static let avisoNaoRecongelar = "NÃO RECONGELAR"

    public static let campoOk = "ok"
    public static let campoFalta = "falta"

    /// O estado do lote na prévia da primeira impressão.
    ///
    /// O código do lote nasce quando a pessoa confirma — é `GeradorDeLote` quem
    /// o atribui, dentro de `etiquetarEImprimir`. Marcar a linha como «falta»
    /// seria mentira: não há nada a preencher, e a pessoa ficaria procurando um
    /// campo que não existe na tela anterior.
    public static let campoAoConfirmar = "ao confirmar"

    /// Campo vazio na etiqueta: espaço em branco parece falha de impressão.
    public static let valorVazio = "—"

    public static let botaoEditar = "Voltar e editar"

    /// A frase do bloqueio.
    ///
    /// Diz o que falta e por que a impressão não sai — «campo obrigatório» não
    /// explica nada a quem está de luva com a impressora ligada.
    public static let bloqueio = "Etiqueta incompleta parece registro e não sustenta autuação. A impressão fica barrada até o campo ser preenchido."

    public static func botaoImprimir(quantidade: Int) -> String {
        "Imprimir \(quantidade) etiquetas"
    }

    /// `UN. VILA NOVA` — a unidade no canto do cabeçalho, como no site.
    public static func cabecalhoDaUnidade(_ nomeDaUnidade: String) -> String {
        "UN. " + nomeDaUnidade.uppercased()
    }
}
