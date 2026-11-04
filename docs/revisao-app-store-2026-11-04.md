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

## Depende de você antes de enviar

1. **Domínio real (2.1).** O build de Release aponta para `https://api.bopra.example`, e o QR da
   etiqueta e o link universal para `app.bopra.example`. Sem o domínio real, o revisor não entra
   com conta (só na demonstração) e o QR leva a uma página que não existe. Trocar em `ios/project.yml`
   (`SANIFLOW_API_URL`, `SANIFLOW_SITE_URL`) e em `EtiquetaDeManipulado.baseDoQr`.
2. **Política de privacidade (5.1.1(i)).** O app grava a localização na foto da não conformidade e no
   registro da visita; a política cita fotos, mas não a localização. Também não cita Face ID nem
   notificações. O texto jurídico é decisão sua.
3. **Exclusão de conta (5.1.1(v)).** O app não cria conta (o acesso vem por convite no portal), então
   a exigência não se aplica hoje. Se o app passar a criar conta, precisa de "Excluir conta" dentro dele.
4. **Rede local e testes (2.2).** O texto `NSLocalNetworkUsageDescription` diz "durante os testes do
   aplicativo" e a exceção de ATS para `localhost` vai também no Release. Se o Bopra não roda em
   servidor da rede da cozinha, tire os dois do Release.
5. **App Store Connect.** Ficha de privacidade (e-mail, nome, fotos, localização, identificadores),
   questionário de classificação etária (inclui as perguntas de rede social), notas para o revisor
   com o caminho da demonstração e as funções novas (Etiquetar e reimpressão), e capturas sem preço.
6. **iPad.** O app declara iPhone e iPad; a Apple revisa num iPad Air 11". Rodar os fluxos principais
   no simulador de iPad antes de enviar.
