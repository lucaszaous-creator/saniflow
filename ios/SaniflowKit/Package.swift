// swift-tools-version: 5.9
import PackageDescription

/*
 SaniflowKit — o domínio do produto em Swift puro.

 Espelha `core/` (Kotlin) regra por regra. As duas implementações precisam
 concordar: um prazo de validade calculado diferente no iPhone e no Android faz
 a mesma cozinha imprimir duas etiquetas contraditórias para o mesmo lote.

 O contrato compartilhado está em `docs/regras-de-dominio.md`, e o pacote não
 depende de UIKit nem de SwiftUI de propósito — assim roda no teste, no widget e
 na extensão de Live Activity sem arrastar a interface junto.
 */
let package = Package(
    name: "SaniflowKit",
    /*
     macOS entra na lista só para o `swift test` rodar sem simulador na
     integração contínua. O produto é iOS; o pacote não usa nada específico de
     Mac, e o alvo de Live Activity fica atrás de `canImport(ActivityKit)`.
     */
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "SaniflowKit", targets: ["SaniflowKit"])
    ],
    targets: [
        .target(name: "SaniflowKit"),
        .testTarget(name: "SaniflowKitTests", dependencies: ["SaniflowKit"])
    ]
)
