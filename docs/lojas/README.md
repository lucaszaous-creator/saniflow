# Bopra nas lojas

Textos e respostas prontos para colar no App Store Connect e no Google Play
Console. Foram levantados do código em 05/11/2026: quando entrar permissão, SDK
ou coleta de dado nova num app, atualize a ficha de privacidade correspondente
antes do próximo envio.

| Arquivo | O que tem |
| --- | --- |
| [app-store.md](app-store.md) | Nome, subtítulo, textos, palavras-chave, URLs, categoria, classificação etária, ficha de privacidade, exportação e notas para o revisor (com a conta de revisão e o modelo de venda para empresas, diretriz 3.1.3(c)) |
| [contas-de-revisao.md](contas-de-revisao.md) | A conta de revisão da Apple e do Google, sem demonstração no app: criar na produção, semear dados de exemplo, manter válida e onde colar as credenciais |
| [google-play.md](google-play.md) | Página da loja, acesso ao app, classificação de conteúdo, público-alvo, segurança dos dados e declarações de serviço em primeiro plano |
| [capturas.md](capturas.md) | Tamanhos exigidos, quais telas e como gerar cada um |
| Esta página, no fim | Os botões das lojas no site (`site/lojas.json`) |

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
6. Com o app aprovado e visível na loja, colar o endereço dele em
   `site/lojas.json` (seção abaixo) e publicar o site de novo.

## Os botões das lojas no site

O site mostra "Disponível no Google Play" e "Baixar na App Store" na seção
Aplicativos (`#app`) e no rodapé da landing, em português e em espanhol. Os
endereços ficam num lugar só, `site/lojas.json`:

```json
{
  "android": "https://play.google.com/store/apps/details?id=com.royalhoteis.manutencao",
  "ios": ""
}
```

- **Onde copiar.** Google Play: no Play Console, *Ver na Google Play*, ou o
  endereço `https://play.google.com/store/apps/details?id=<pacote>` (o pacote do
  Bopra é `com.royalhoteis.manutencao`, ver [`../play-store.md`](../play-store.md)).
  App Store: no App Store Connect, *Informações do app* > *Ver na App Store*, um
  endereço `https://apps.apple.com/...`.
- **Só a loja com endereço ganha botão.** Com o campo vazio, nada aparece: nem
  botão, nem lugar vazio. Parâmetro de rastreio (`utm_*`, `hl`, `pt`, `ct`) sai
  sozinho; endereço fora de `play.google.com/store/apps/details?id=` ou de
  `apps.apple.com` faz a publicação parar com o motivo.
- **Como entra.** O HTML só guarda o lugar, `<div class="store-links"
  data-lojas></div>`. `ferramentas/publicar-site.mjs` (publicação na VPS) e o
  servidor local (`api/scripts/localhost-server.mjs`) trocam esse lugar pelos
  botões, com `ferramentas/lojas.mjs`. O `lojas.json` não é publicado.
- **Os textos acompanham.** Os botões entram sozinhos, mas as frases que dizem em
  que pé estão os apps são texto fixo: a seção Aplicativos, as Dúvidas e o
  JSON-LD da landing (pt e es), `sobre.html`, `es/acerca.html`, `termos.html`,
  `es/terminos.html`, `llms.txt` e os guias (editados em
  `ferramentas/gerar-guias.py`, com a data de revisão `REVISAO_LOJAS`). Ao
  preencher o iOS, troque "o aplicativo iOS está em validação e ainda não foi
  publicado na App Store" nesses lugares. O teste "site/lojas.json é válido e os
  textos do site dizem o mesmo que ele" (`ferramentas/testar-publicacao.mjs`)
  falha se uma página disser que nenhum app está nas lojas com um endereço
  preenchido, ou anunciar uma loja sem endereço.
- **Conferir.** `node --test ferramentas/testar-publicacao.mjs` e
  `npx e2e run tests/landing.e2e.ts` (o teste "os botões das lojas seguem
  site/lojas.json").
