# Plano de confiança antes da produção

Consolidado em 2026-10-26 a partir de cinco revisões somente leitura: pendências de
produção, front-end, infra e DX, experiência do cliente (CX) e SEO/AEO/GEO.
A VPS fica para depois. O objetivo desta fase é chegar à produção sabendo que o produto
funciona de ponta a ponta, sem surpresa no primeiro cliente.

## Já feito nesta rodada (branch `claude/sleepy-mendel-964dob`)

- Portal: botões de ação principais voltaram a ter cor (estavam cinza, sem estilo).
- Portal: menu lateral fechado no celular saiu da ordem do Tab; foco volta ao botão.
- Portal: erro de assinatura vencida (`ASSINATURA_NECESSARIA`) explica o que fazer, em
  vez de "o servidor recusou este registro"; saudação conforme o horário.
- Broto não abre sozinho no login nem no celular; imagens dele caíram de 0,9 MB para
  cerca de 95 KB cada.
- Foco visível com contraste 3:1, textos mínimos de 9 px e cinzas mais escuros no site.
- Movimento: revelação ao rolar, entrada do hero, troca suave de abas, menu animado,
  transição entre áreas do portal, contagem de indicadores, diálogo animado; respeita
  `prefers-reduced-motion`.
- DX: `.nvmrc` (Node 22), `.editorconfig`, `backup-hook.mjs` usa `python3` fora do Windows.

## Pacote comercial (segunda rodada, mesma branch)

- **Landing:** texto de produção (sem "localhost" ou "em desenvolvimento"), h1 e
  descrição com termos de busca, parágrafo de entidade, faixa de confiança, guias,
  FAQ com 11 perguntas reais (RDC 216, preço, avaliação, cancelamento, offline, dados) e
  seção **Solicitar acesso** com formulário que monta um e-mail pronto.
  O endereço fica em `data-contact-email` do formulário e no link `contato@bopra.example`
  de `site/index.html` e do rodapé do portal: **troque pelo canal real antes do lançamento**.
- **SEO/AEO/GEO:** JSON-LD (Organization, WebSite, SoftwareApplication com os três planos,
  FAQPage), Open Graph, favicon SVG, `apple-touch-icon`, `site.webmanifest`, `llms.txt`,
  títulos falsos do mock rebaixados a texto, captura Android em WebP (30 KB em vez de 191 KB).
  Quatro guias em `site/guias/`, gerados por `ferramentas/gerar-guias.py`; um teste em
  `ferramentas/testar-vercel.mjs` garante que o FAQ do JSON-LD repete o texto visível.
- **Demonstração na Vercel:** `ferramentas/build-vercel.mjs` troca o texto comercial pelos
  avisos de demonstração e falha se a frase de origem sumir.
- **Portal (CX):** faixa de assinatura com dias restantes da avaliação e atalho para os
  planos, cartão "Primeiros passos" para contas novas, estado vazio de unidades, rodapé
  com Guias e Suporte, login sem o aviso "não é ambiente de produção" fora da demonstração.
- **DX:** README enxuto com "Como rodar" e tabela de pré-requisitos, diário movido para
  `docs/diario-de-verificacao.md`, `CONTRIBUTING.md`, atalhos `npm run dev|test|check:site`,
  `engines` alinhado em Node 22 e 14 arquivos sem uso removidos de `site/`.

### Para revisar antes do lançamento

- Canal de contato real (e-mail, WhatsApp ou formulário com backend).
- Valores numéricos das normas citados nos guias (RDC 216/2004: < 5 °C refrigerado,
  5 dias a ≤ 4 °C, ≤ −18 °C congelado, > 60 °C por até 6 h, 60 °C → 10 °C em 2 h; RDC 275/2002:
  grupos 76–100 %, 51–75 %, 0–50 %) e os links das fontes, com aceite da RT que assina os guias.
- Nome e CRN da responsável técnica no byline dos guias.
- Ao ter domínio: trocar `https://bopra.example/` no JSON-LD e no `llms.txt`, remover `noindex`
  e o `X-Robots-Tag` global, tirar o `Disallow: /` do build, publicar canônica e sitemap.

## 1. Staging sem VPS (maior ganho de confiança)

A API é um processo HTTP único, sem cron e sem escrita em disco (`api/src/server.js`,
`infra/deploy/compose.yaml`). Roda em PaaS com Docker (Render, Fly.io, Railway, Cloud Run)
com **uma instância** — o limite de contas e o rate limit são em memória.

1. Criar projeto Supabase de staging; `supabase db push` das migrations de
   `infra/supabase/migrations`; criar as roles dedicadas; ajustar `site_url`/redirects
   (`infra/supabase/config.toml:35-36`).
2. Subir a API no PaaS com o `api/Dockerfile`, 1 réplica, sem autoscale.
   Atenção: `TRUSTED_PROXIES` exige CIDR explícita (`api/src/environment.js:20-25`);
   sem isso todos os usuários dividem o limite de 5 logins/15 min do IP do balanceador.
3. Projeto Vercel de staging com rewrite de `/v1/*` para a API (o portal usa
   `location.origin`) e build sem `demoOnly`.
4. Uptime check de `/health` e `/ready`; log drain do PaaS.
5. Rodar `api/scripts/preflight-deploy.mjs` e os e2e `site/test/*.e2e.cjs` contra o staging.
6. Ensaiar backup e restauração (`ferramentas/backup-local.py`, `backup-testar.py`) e
   registrar RPO/RTO.

## 2. Experiência do cliente (CX)

Fazer já (horas):
- Texto de "produção": remover localhost, "simulação" e "em desenvolvimento" da landing,
  do login e do rodapé (`site/index.html:3,8,22,23,25`, `site/portal/index.html:56`).
- Caminho do interesse ao trial: "Começar 14 dias grátis" levando a formulário curto ou
  WhatsApp; "Fale conosco" no cabeçalho, rodapé e plano Rede.
- FAQ com as objeções reais: LGPD, dono dos dados e exportação, offline, suporte,
  cancelamento, nota fiscal, fim do trial.
- Faixa "Avaliação: faltam N dias · Escolher plano" no portal.
- Estado vazio com ação no painel e em Unidades ("Cadastre sua primeira unidade").
- Regra de senha consistente (login aceita 8, redefinição exige 12).

Maiores (dias):
- Onboarding guiado de 4 passos (unidade → equipamento → membros → primeira visita).
- Convite de membro por e-mail com link para a própria pessoa definir a senha.
- SMTP configurado e recuperação de senha testada de ponta a ponta; recuperação no iOS.
- Dossiê em PDF por unidade e período; foto de não conformidade pela web.
- E-mails de ciclo de vida (boas-vindas, D+3, D-3/D0 do trial, falha de pagamento).
- Notificações reais: validade vencendo, temperatura fora da faixa, ação atrasada.
- Termos de Uso, Política de Privacidade e página de segurança dos dados.
- 2 a 3 clientes piloto com depoimento.

## 3. SEO, AEO e GEO

Fazer já (sem domínio):
- Título, descrição e h1 com termos de busca reais (RDC 216, boas práticas, nutricionista,
  RT) e um parágrafo de entidade: o que é, para quem, preço, Brasil.
- Rebaixar os h2/h3 do mock do produto na landing para texto comum.
- JSON-LD (Organization, SoftwareApplication com ofertas, FAQPage igual ao FAQ visível).
- Guias com resposta direta de 40–60 palavras, autor RT com CRN e data:
  validade de manipulados, planilha de temperatura (RDC 216), etiqueta de manipulados
  (sem prometer impressão), checklist RDC 216/275.
- `llms.txt`, favicon SVG, manifest, apple-touch-icon, `og:*`.
- Imagem `screens/android-home.png` (1284×2778) com `srcset`/WebP.

No lançamento (com domínio):
- `node ferramentas/publicar-site.mjs --dominio https://SEU-DOMINIO --contato contato@SEU-DOMINIO --indexar`
  e `BOPRA_SITE_DIR=../../dist/site` no deploy (ver `infra/deploy/README.md`). O script troca
  o domínio provisório, libera a indexação das páginas públicas, gera `sitemap.xml` com
  `hreflang` e `robots.txt`, e recusa publicar com sobras do domínio provisório.
- A demonstração na Vercel continua com `noindex` e `Disallow: /` de propósito.
- Search Console e Bing Webmaster com o `sitemap.xml`.

## 4. Infra e DX

- README como guia de entrada: mover o diário de verificação para `docs/`, seção única
  "como rodar" com pré-requisitos por camada; JDK 21 (o CI usa 21, o README diz 17+).
- ESLint + Prettier em commit isolado só de formatação (`site/portal/portal.js` tem linhas
  de 2.500 caracteres; `site/demo.css` tem uma linha de 16.870).
- Remover arquivos sem uso em `site/`: `site-v2.css`, `site-unified.css`,
  `manager-site.css`, `pricing.css`, `comercial-poster.png`, `saniflow-comercial-30s.mp4`
  e as imagens de `screens/` não referenciadas.
- CI: rodar os e2e Playwright; varredura de segredos; workflow manual de
  deploy do staging.
- Nome legado `saniflow`: não renomear roles nem métricas agora; documentar a decisão.

## 5. Bloqueadores que continuam para a produção

Domínio, VPS (ou o PaaS do staging promovido), SMTP, Stripe live com os três planos e
solução de nota fiscal (Stripe Tax não atende o Brasil), páginas legais, ensaio de
restauração e aceite das regras sanitárias por profissional habilitado.
