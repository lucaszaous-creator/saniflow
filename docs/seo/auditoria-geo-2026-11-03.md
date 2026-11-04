# Auditoria GEO, AEO e SEO — 03/11/2026

**Site:** https://bopra.com.br (produção) · **Tipo:** SaaS B2B (nutricionistas RT, consultorias, serviços de alimentação), pt-BR e /es
**Método:** skill `geo-audit` (pesos: citabilidade 25%, autoridade de marca 20%, E-E-A-T 20%, técnico 15%, dados estruturados 10%, plataformas 10%), com os critérios de `geo-citability`, `geo-schema`, `geo-technical`, `geo-crawlers`, `geo-llmstxt` e `geo-platform-optimizer` aplicados por script sobre o site no ar: as 26 URLs do sitemap baixadas com `curl`, cada `<head>` e cada bloco JSON-LD lidos e validados, `robots.txt`, `llms.txt`, `llms-full.txt` e os gêmeos `.md` conferidos, redirecionamentos e 404 testados. Presença da marca procurada em buscador ("Bopra" + segurança alimentar, `site:bopra.com.br`).
**Limites:** sem Search Console, sem Bing Webmaster, sem PageSpeed medido (o conector do Ubersuggest pede autorização), sem volume de busca novo. Nenhum número de mercado aqui foi estimado.

## Nota

| Categoria | Antes | Peso | Depois (estimado, só o que mudou no site) |
|---|---|---|---|
| Citabilidade para IA | 68 | 25% | 75 |
| Autoridade de marca | 8 | 20% | 8 |
| E-E-A-T do conteúdo | 45 | 20% | 55 |
| Técnico | 85 | 15% | 88 |
| Dados estruturados | 72 | 10% | 84 |
| Plataformas | 20 | 10% | 20 |
| **GEO total** | **50 / 100 (fraco)** | | **≈ 56 / 100** |

Leitura honesta: a base técnica é boa (HTML estático, robôs de IA liberados por nome, `llms.txt`, `llms-full.txt`, Markdown de cada página, sitemap com `hreflang`, guias com resposta direta e fontes oficiais). O que deixa o Bopra "MUITO fraco" para buscadores e assistentes é o que está **fora do código**: o domínio não aparece em buscador nenhum que testamos, não há menção do Bopra em nenhum outro site, nenhum perfil oficial (`sameAs`) e nenhuma avaliação. Autoridade de marca e plataformas valem 30% da nota e só sobem com o checklist do dono no fim deste documento. As correções de código atacam o resto.

## Achados por prioridade

### Crítico (fora do código)

| # | Achado | Evidência |
|---|---|---|
| C1 | O site não aparece indexado no buscador testado. | `site:bopra.com.br` e "Bopra" + "boas práticas" não trazem nenhuma página do domínio. O `Last-Modified` da home é de 03/11/2026; o site é novo. Sem Search Console, Bing Webmaster e IndexNow, a descoberta depende de links externos, que não existem. |
| C2 | Nenhuma menção externa da marca. | Buscas por "Bopra" retornam só homônimos (Boppr, Bopp Service). Assistentes de IA recomendam o que outras fontes citam; hoje não há nenhuma. |

### Alta (corrigidas neste trabalho)

| # | Achado | Página | Correção |
|---|---|---|---|
| A1 | A home em português não tinha frase de entidade visível ("O Bopra é…"). A versão em espanhol tinha. É o trecho que um assistente cita para responder "o que é o Bopra". | `/` | Faixa "Para quem é" virou a definição: o que é, para quem, módulos, preço e avaliação. |
| A2 | O FAQ da home não respondia "O que é o Bopra?" e 9 de 11 respostas tinham menos de 40 palavras (23 a 38). | `/` | Nova primeira pergunta "O que é o Bopra?" (55 palavras), e as duas respostas mais curtas (cancelamento, etiquetas) passaram a 40–60 palavras, com o JSON-LD igual ao texto visível. |
| A3 | A home não ligava os guias-pilar das buscas de maior volume (RDC 216: 9.900/mês; manual de boas práticas: 3.600/mês; POPs). Só ligava 4 guias práticos. A home em espanhol não ligava nenhum guia específico, e o cartão da NOM-251 (14.800 + 12.100/mês no México) apontava para o DOF, fora do site. | `/`, `/es/` | A home ganhou 4 cartões (RDC 216, Manual, POPs, RDC 275). O cartão da NOM-251 em /es aponta para o resumo próprio (que cita o DOF), e uma linha liga os 4 guias práticos em espanhol. |
| A4 | Não havia página "Sobre" nem política editorial. Os guias são assinados por "Equipe Bopra", sem dizer como são feitos. Para E-E-A-T e para assistentes, autoria sem processo declarado pesa pouco. | site | `sobre.html` e `es/acerca.html` (AboutPage): o que é, para quem, fase do produto com os limites, e "Como fazemos os guias" (fonte oficial com o item, datas, sem valor inventado, interesse comercial declarado, sem prova social fabricada, canal de correção). Ligadas do rodapé de todas as páginas e da assinatura de cada guia; `publishingPrinciples` no Article e na Organization. |
| A5 | Lacunas de conteúdo diante da pesquisa de palavras-chave e do pedido: "checklist RDC 275" e "POP higienização" não tinham página. | `/guias/` | Duas páginas-pilar novas, com texto conferido no original (ver "Valores novos para revisão da RT"): `guias/rdc-275-resumo.html` e `guias/pop-higienizacao-instalacoes-equipamentos.html`. |

### Média (corrigidas)

| # | Achado | Correção |
|---|---|---|
| M1 | 24 de 26 páginas sem `og:image` nem `twitter:title/description` (só as duas landings tinham). Link compartilhado em WhatsApp ou LinkedIn saía sem imagem. | Gerador e páginas legais passam a declarar `og:image` (ícone 1024×1024, o mesmo da landing), dimensões, `alt` e `twitter:*`. Falta arte 1200×630 (item do dono). |
| M2 | As normas não eram entidades: o Article citava a RDC 216 só como texto. | Nós `Legislation` com `@id` estável para RDC 216/2004, RDC 275/2002 e NOM-251-SSA1-2009 (identificador, data, órgão, jurisdição, URL oficial) e `Article.about` apontando para eles em 10 guias. |
| M3 | Títulos sem a forma das buscas pedidas: "planilha de controle de temperatura", "etiqueta de validade", "software para nutricionista". | Títulos e descrições ajustados (slugs, H1 e conteúdo mantidos): "Planilha de controle de temperatura de geladeira", "Etiqueta de validade de alimentos manipulados", "Software para nutricionista RT: como escolher". |
| M4 | Os guias e as páginas legais pediam a Bricolage Grotesque ao Google Fonts (3 famílias numa folha que bloqueia a renderização), enquanto a landing já serve essa fonte do próprio site. | `@font-face` local em `guias.css` com `preload`; o pedido ao Google Fonts ficou só com Figtree e JetBrains Mono. |
| M5 | `llms.txt` em espanhol dizia "1 unidad / 5 unidades", e a landing e os guias dizem "local". | Corrigido para "1 local / 5 locales / 20 locales"; entradas novas para as 2 páginas-pilar e o Sobre; títulos renomeados atualizados. |
| M6 | Descrição de `/es/terminos.html` com 161 caracteres (limite do projeto: 160). | 151 caracteres. |
| M7 | `dateModified` era global (27/10) em todos os guias. Página revista não mostrava a data nova, e o `lastmod` do sitemap não mudava. | `modified` por página no gerador; as revistas hoje mostram "Atualizado em 03/11/2026" e o sitemap herda essa data. |

### Baixa (registradas, não alteradas)

| # | Achado | Por quê |
|---|---|---|
| B1 | O Markdown da home liga `/demo.html`, que o `robots.txt` fecha. | Inofensivo (o link não é indexado); mexer exigiria tratar o conversor. |
| B2 | `/index.html` responde 200 e duplica `/`. | A canônica resolve; um 308 no Caddy seria mais limpo. |
| B3 | `landing.css` com 42 KB bloqueia a renderização da home. | Medir no PageSpeed antes de dividir CSS. |
| B4 | `HowTo` não foi adicionado aos passo a passo. | O Google deixou de mostrar HowTo em 2023 e os passos já estão em `<ol>` legível; um esquema a mais não traria ganho mensurável. |
| B5 | `site/brand/README.md` é publicado junto com o site. | Sem impacto de busca; pode sair do filtro de `publicar-site.mjs`. |

## Achados verificados com o Jev em 03/11

Auditoria no site em produção (26 páginas, celular e desktop, medida no navegador), recebida durante este trabalho:

| # | Achado | O que foi feito |
|---|---|---|
| J1 | O primeiro parágrafo depois do h1 dos guias era um resumo de 16 a 33 palavras; a resposta de 40 a 60 palavras vinha depois, num bloco. | O gerador põe a resposta direta (os mesmos 40–60 palavras e os mesmos valores normativos já publicados) como primeiro parágrafo depois do h1, em pt e es; o bloco "Resposta rápida" saiu para não repetir o texto. O mesmo nas páginas Sobre e Acerca. O glossário, que não tem resposta única, mantém o resumo. |
| J2 | Os gêmeos Markdown respondem 200, mas o `llms.txt` não lista nenhum `.md` e as páginas não mandam cabeçalho `Link`. | O `<link rel="alternate" type="text/markdown">` **já estava** no `<head>` de todas as páginas no ar (conferido com `curl` em `/guias/rdc-216-resumo.html`; é posto por `publicar-site.mjs`). Agora o `llms.txt` lista o `.md` de cada página, e o `infra/deploy/Caddyfile` manda `Link: <….md>; rel="alternate"; type="text/markdown"` nas páginas públicas (`*.html` e as quatro pastas). Não deu para rodar `caddy validate` nesta máquina (sem caddy nem docker); o job do CI que valida o Caddyfile confere. |
| J3 | `og:image` em só 2 de 26 páginas. | Resolvido (M1). |
| J4 | Nenhuma fonte com preload nos guias e nas páginas legais. | Resolvido (M4): `preload` da Bricolage servida pelo próprio site. |
| J5 | Sem `hreflang` nas páginas sem tradução (manual, POPs, RDC 216, NOM-251). | Não era erro (sem par, não há o que declarar), mas agora as páginas sem tradução declaram `hreflang` de si mesmas e `x-default`, incluindo as duas páginas novas. |
| J6 | `/es/terminos.html`: descrição de 161 caracteres e CLS de 0,103 no desktop. | Descrição com 151 (M6). O CLS não foi medido de novo; a causa provável é a troca de fonte do título vinda do Google Fonts, que agora é local com `preload`. Medir depois do deploy. |

Descartados pelo Jev e não alterados: FAQ do JSON-LD presente no DOM em `<details>`; TTFB de 60 ms; gêmeos `.md` com 200.

## Conferido e correto (não mexi)

- **Sitemap completo e só com páginas 200**: as 26 URLs respondem 200; `/alergenos/` fica de fora de propósito (consulta dinâmica com `noindex,nofollow`). Depois desta mudança, o ensaio de publicação gera 30 URLs (+ RDC 275, POP de higienização, Sobre, Acerca), todas com `.md` e no `llms.txt`.
- **Indexação e robôs**: `index,follow` nas páginas públicas; `robots.txt` libera por nome Googlebot, Bingbot, Google-Extended, Applebot(-Extended), GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User e CCBot, e fecha só portal e demonstrações.
- **Renderização**: todo o conteúdo dos guias, das landings e das páginas legais está no HTML estático; nada depende de JavaScript para aparecer.
- **Únicos por página**: título (30–59 caracteres), descrição (127–158), canônica própria, um `h1`, `hreflang` recíproco onde há par; as páginas-pilar sem par não declaram `hreflang`, o que está certo.
- **Técnico**: HTTPS com HSTS, CSP, `X-Content-Type-Options`, 308 de http e de www para o domínio canônico, 404 real.
- **Guias**: resposta rápida de 40–60 palavras, FAQ de 40–60 palavras igual ao JSON-LD, tabelas reais, `BreadcrumbList`, `DefinedTermSet` no glossário, fontes oficiais com link.

## E-E-A-T: autoria de RT

**Fora do escopo por ora (decisão do dono):** os guias são assinados pela "Equipe Bopra". Não há nome, CRN nem revisão de nutricionista em nenhuma página, e nada foi inventado. Quando houver uma RT revisora, o caminho é `reviewedBy` (Person com nome, CRN e região) no Article e uma linha "Revisado por" na assinatura. Até lá, a página Sobre explica o processo sem prometer revisão.

## Valores novos para revisão da RT

Os dois guias novos usam só texto conferido em 03/11/2026 no original, mas são valores que ainda não estavam no site:

- **RDC 275/2002** (BVS, texto e Anexo II republicado): âmbito do item 1.2 do Anexo I; art. 1º a 5º (180 dias para o Anexo I; demais itens de imediato; exceção do art. 4º; Portaria SVS/MS nº 326/1997); assinaturas do item 4.1.2 e conteúdo do 4.1.3; itens 5.1 a 5.4 (registros guardados por período superior à vida de prateleira); as partes A a F da lista, as opções SIM/NÃO/NA, os blocos 1 a 5 e os subtítulos 1.1–1.20, 2.1–2.4, 3.1–3.6, 4.1–4.5, 5.1–5.2; o uso da classificação para o "panorama sanitário". Os percentuais dos grupos 1 a 3 já estavam no site.
- **POP de higienização** (RDC 216/2004 na BVS): definições 2.6, 2.7, 2.8, 2.14 e 2.16; itens 4.2.1 a 4.2.7; 4.11.2, 4.11.3 (30 dias) e 4.11.5. O modelo **não traz** concentração, tempo de contato nem temperatura de saneante: manda seguir o rótulo e o RT. Os exemplos de superfícies (bancada, fatiador, piso, câmara fria) e de limpezas não rotineiras (câmara, coifa, caixa de gordura) são ilustrativos.
- **Legislation no JSON-LD**: RDC 216 de 15/09/2004, RDC 275 de 21/10/2002 (republicada no DOU de 06/11/2002), NOM-251 publicada no DOF em 01/03/2010, emitida pela Secretaría de Salud.

## Checklist do dono (fora do código)

Em ordem de impacto:

1. **Google Search Console**: verificar `bopra.com.br` (registro TXT no Registro.br), enviar `https://bopra.com.br/sitemap.xml` e pedir indexação da home, de `/guias/rdc-216-resumo.html`, `/guias/manual-de-boas-praticas.html` e `/es/guias/nom-251-ssa1-2009-resumen.html`.
2. **Bing Webmaster Tools**: importar do Search Console e enviar o sitemap (o ChatGPT e o Copilot buscam pelo índice do Bing). Depois, publicar com `--indexnow-chave` e rodar `node ferramentas/avisar-buscadores.mjs --chave …` a cada deploy.
3. **Publicar esta mudança** com `node ferramentas/publicar-site.mjs --dominio https://bopra.com.br --contato contato@bopra.com.br --indexar` e conferir no ar `sitemap.xml` (30 URLs), `llms.txt` e `/sobre.html`.
4. **Perfis oficiais e `sameAs`** (LinkedIn, YouTube, Crunchbase), **WhatsApp**: fora do escopo por ora, por decisão do dono. Nada foi criado no site.
5. **Google Perfil da Empresa**: só se houver endereço ou área de atendimento que possa ser declarada; para SaaS sem atendimento presencial, é opcional.
6. **Revisão técnica por RT com nome e CRN**: fora do escopo por ora, por decisão do dono. O site segue com autoria institucional e a política editorial da página Sobre.
7. **Arte de compartilhamento 1200×630** (pt e es) para trocar o ícone no `og:image`.
8. **Menções e links reais**: artigo ou entrevista em associação, conselho regional, faculdade de nutrição, blog de consultoria; participação útil em grupos de RTs; resposta a perguntas no Reddit e no Quora em português e espanhol, sem spam.
9. **Diretórios e avaliações** conforme `docs/seo/plano-diretorios.md` (Capterra, G2, GetApp, SaaSHub, AlternativeTo), só com clientes reais avaliando.
10. **Wikidata**: só depois de existirem fontes independentes falando do Bopra; sem referência, a entrada é apagada.
11. **Medir**: PageSpeed (LCP, INP, CLS) da home e de um guia em produção; em 30 dias, comparar impressões no Search Console e rodar esta auditoria de novo (`geo-compare`).

## Arquivos alterados

- `ferramentas/gerar-guias.py`: resposta direta como primeiro parágrafo depois do h1, `hreflang` próprio nas páginas sem tradução, `og:image` e `twitter:*`, fonte local, `Legislation` + `about`, `publishingPrinciples`, `modified` por página, link "Como fazemos os guias" na assinatura e "Sobre" no rodapé, 3 títulos ajustados, 2 guias novos, links contextuais nos POPs e no checklist.
- `site/guias/*.html`, `site/es/guias/*.html`: regenerados; novos `site/guias/rdc-275-resumo.html` e `site/guias/pop-higienizacao-instalacoes-equipamentos.html`.
- `site/guias/guias.css`: `@font-face` da Bricolage local.
- `site/index.html`, `site/es/index.html`: frase de entidade (pt), FAQ, links para guias-pilar, rodapé, `publishingPrinciples` e `knowsAbout` na Organization.
- `site/landing.css`: estilo da linha de guias em /es; `site/404.html`: versão do CSS.
- `site/sobre.html`, `site/es/acerca.html`: novos.
- `site/privacidade.html`, `site/termos.html`, `site/es/privacidad.html`, `site/es/terminos.html`: `og:image`, `twitter:*`, fonte local, link do Sobre; descrição de `/es/terminos.html`.
- `site/llms.txt`: páginas novas, títulos novos, "local" em espanhol, o `.md` de cada página.
- `infra/deploy/Caddyfile`: cabeçalho `Link` para o Markdown das páginas públicas.
- `tests/seo.e2e.ts`: teste exato dos links da home para os guias-pilar e o Sobre, do Sobre e da entidade `Legislation`; teste do Jev para os cartões das normas.
