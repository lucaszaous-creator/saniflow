# Bopra nas lojas

Textos e respostas prontos para colar no App Store Connect e no Google Play
Console. Foram levantados do código em 05/11/2026: quando entrar permissão, SDK
ou coleta de dado nova num app, atualize a ficha de privacidade correspondente
antes do próximo envio.

| Arquivo | O que tem |
| --- | --- |
| [app-store.md](app-store.md) | Nome, subtítulo, textos, palavras-chave, URLs, categoria, classificação etária, ficha de privacidade, exportação e notas para o revisor (com o caminho da demonstração e o modelo de venda para empresas, diretriz 3.1.3(c)) |
| [google-play.md](google-play.md) | Página da loja, acesso ao app, classificação de conteúdo, público-alvo, segurança dos dados e declarações de serviço em primeiro plano |
| [capturas.md](capturas.md) | Tamanhos exigidos, quais telas e como gerar cada um |

Também valem:

- [`../play-store.md`](../play-store.md): como o AAB é gerado e assinado (o Bopra
  sai como atualização do Royal Manutenção) e a ordem de envio no Play.
- [`../revisao-app-store-2026-11-04.md`](../revisao-app-store-2026-11-04.md): a
  última revisão do iOS pelas diretrizes da Apple. Rode a skill
  `app-store-review` de novo antes de cada envio e registre em `docs/`.
- [`../dados-da-empresa.md`](../dados-da-empresa.md): a razão social que vai no
  copyright da App Store e no nome do desenvolvedor.

## O que só a dona faz

1. Conta Apple Developer da empresa (exige o D-U-N-S) e conta Google Play.
2. Criar o app no App Store Connect com o bundle `br.com.bopra`, ligar
   "Associated Domains" no App ID e pôr o `APPLE_APP_ID` na VPS
   (`infra/deploy/README.md`).
3. Criar a conta de revisão (comando em [app-store.md](app-store.md), seção 6) e
   colar usuário e senha nos dois consoles.
4. Gerar as capturas nos tamanhos da loja ([capturas.md](capturas.md)) e pedir o
   gráfico de recursos do Play.
5. Colar os textos, responder os formulários e enviar.
