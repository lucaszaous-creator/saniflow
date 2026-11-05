# Revisão do app iOS pelas diretrizes da App Store (04/11/2026)

Feita com a skill `app-store-review` (`.claude/skills/app-store-review`, de
[safaiyeh/app-store-review-skill](https://github.com/safaiyeh/app-store-review-skill),
versão 1.5.0, licença MIT), contra o código de `ios/`.

## Corrigido nesta revisão

| Diretriz | O que era | O que ficou |
|---|---|---|
| 5.1.1(iv) | A tela de preparo pedia os avisos com "Permitir os avisos" e oferecia "Agora não" antes da caixa do sistema | Um botão só, "Continuar", abre a caixa do iOS; quem recusa vê "Abrir os Ajustes" e "Seguir sem os avisos" |
| 5.1.1(i) | Nenhum link para a política de privacidade dentro do app | "Política de privacidade" e "Termos de uso" na entrada e no fim da tela inicial (`PaginasDoSite`, `SANIFLOW_SITE_URL`) |
| Manifesto de privacidade | O app usa `UserDefaults` (sessão e widget no grupo `group.br.com.bopra`) sem `PrivacyInfo.xcprivacy`; o envio é recusado na hora do upload | `ios/Privacidade/App` e `ios/Privacidade/Widgets`: sem rastreamento, `UserDefaults` com os motivos `CA92.1` e `1C8F.1` |

## Conferido e em ordem

- Textos de permissão específicos: câmera, localização, fotos e Face ID.
- Login só por e-mail e senha (4.8 não se aplica); modo de demonstração para a revisão (2.1).
- Sem compra no app, link de pagamento ou preço (3.1). A assinatura é contratada pela empresa no portal.
- Sem segredo no código, sem API privada, sem `print` de token, sem pedido de avaliação próprio.
- Sem menção a Android ou a "grátis" em texto da interface.
- Modos de segundo plano (`fetch`, `processing`) usados pelo BGTaskScheduler; Live Activities de resfriamento e visita.
- `ITSAppUsesNonExemptEncryption: false` (só HTTPS do sistema).
- Reinício de sessão dos testes de interface só em Debug.

## Corrigido na segunda rodada

| Item | O que ficou |
|---|---|
| Domínio real (2.1) | Release do iOS com a API `https://api.bopra.com.br` e o site `https://bopra.com.br`; QR da etiqueta (núcleo Kotlin e Swift) e links que abrem o app em `app.bopra.com.br`; padrões de Release do Android (Gradle e `android-release.ps1`) e o manifesto Android no mesmo domínio |
| Política de privacidade (5.1.1(i)) | `privacidade.html` e `es/privacidad.html` listam cada permissão dos apps: câmera, localização gravada na foto e na visita, fotos do aparelho, Face ID, notificações e Bluetooth |
| Rede local (2.2) | O texto de `NSLocalNetworkUsageDescription` deixa de falar em testes e diz quando é usado: servidor da empresa na rede local. A exceção de ATS para `localhost` continua, porque os testes de interface do Debug usam o servidor local e ela não tem efeito em produção |

## Fica para o envio

1. **App Store Connect.** Ficha de privacidade (e-mail, nome, fotos, localização, identificadores),
   questionário de classificação etária (inclui as perguntas de rede social), notas para o revisor
   com o caminho da demonstração e as funções novas (Etiquetar e reimpressão), e capturas sem preço.
2. **iPad.** O app declara iPhone e iPad; a Apple revisa num iPad Air 11". Rodar os fluxos principais
   no simulador de iPad antes de enviar. Desde 05/11/2026 o CI roda a entrada da demonstração, o
   Etiquetar e o registro de lote num simulador de iPad (de preferência o Air 11") a cada mudança no
   iOS, e o disparo manual com `capturas_ios` fotografa as telas também no iPad. O iPad declara as
   quatro orientações (`UISupportedInterfaceOrientations~ipad`), como a validação exige de app com
   multitarefa (sem `UIRequiresFullScreen`).
3. **Servidor no ar.** `api.bopra.com.br` e `app.bopra.com.br` precisam responder antes do envio:
   o revisor entra com conta e o QR abre o resumo do lote.
4. **Exclusão de conta (5.1.1(v)).** O app não cria conta (o acesso vem por convite no portal), então
   a exigência não se aplica hoje. Se o app passar a criar conta, precisa de "Excluir conta" dentro dele.

## Impressão direta e link universal (05/11/2026)

- **Bluetooth (5.1.1).** O app passa a usar o Bluetooth LE para a impressora térmica:
  `NSBluetoothAlwaysUsageDescription` diz para que serve, e a busca só começa quando a
  pessoa toca em "Procurar impressoras". A política de privacidade cita o Bluetooth e a
  rede local nos dois apps.
- **Rede local.** O texto de `NSLocalNetworkUsageDescription` fala da impressora na
  rede Wi-Fi da cozinha, que é o uso principal.
- **Associated Domains.** `applinks:app.bopra.com.br` exige a capacidade "Associated
  Domains" no App ID e no perfil de distribuição, e o servidor com `APPLE_APP_ID`
  (`infra/deploy/README.md`).
- **Notas para o revisor.** Explicar que a impressão térmica precisa de uma impressora
  física (Bluetooth LE ou Wi-Fi) e que sem ela o PDF (AirPrint) cobre o mesmo fluxo.
