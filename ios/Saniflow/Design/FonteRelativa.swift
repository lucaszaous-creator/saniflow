import SwiftUI

/// Os estilos de `Tipografia` em versão que acompanha o Dynamic Type.
///
/// Mesmas famílias, pesos e tamanhos-base do design system, presos a um estilo
/// de texto do sistema (`relativeTo:`): quem aumenta a letra nos Ajustes vê a
/// tela crescer junto, sem cortar informação operacional. As telas da
/// responsável técnica (Mais, Plano de ação, Ocorrências, Modelos de visita,
/// Minha conta e recuperação de senha) usam estes.
enum FonteRelativa {
    static let display = Font.custom("BricolageGrotesque-Bold", size: 34, relativeTo: .largeTitle)
    static let titulo = Font.custom("BricolageGrotesque-Bold", size: 26, relativeTo: .title)
    static let secao = Font.custom("BricolageGrotesque-Bold", size: 22, relativeTo: .title2)
    static let numero = Font.custom("BricolageGrotesque-Bold", size: 38, relativeTo: .largeTitle)
    static let cabecalhoDeLinha = Font.custom("Figtree-SemiBold", size: 16, relativeTo: .headline)
    static let corpo = Font.custom("Figtree-Regular", size: 16, relativeTo: .body)
    static let corpoMenor = Font.custom("Figtree-Regular", size: 14, relativeTo: .subheadline)
    static let miudo = Font.custom("Figtree-Regular", size: 13, relativeTo: .footnote)
    static let rotulo = Font.custom("Figtree-SemiBold", size: 14, relativeTo: .subheadline)
    static let selo = Font.custom("Figtree-SemiBold", size: 13, relativeTo: .footnote)
    static let botao = Font.custom("Figtree-SemiBold", size: 16, relativeTo: .body)
    /// Dado: prazo, código de lote, hora. Nunca rótulo.
    static let mono = Font.custom("JetBrainsMono-Medium", size: 14, relativeTo: .subheadline)
}
