# Auditoria SEO das landings (pt-BR e es)

**Data:** 2026-10-27
**Páginas:** `site/index.html` (Brasil, pt-BR) e `site/es/index.html` (América Latina, es)
**Método:** skills `seo-audit` (com `references/title-tags.md`, `international-seo.md`, `ai-writing-detection.md`), `schema` e `copywriting` (`references/ai-tells.md`), instalados em `.agents/skills/`. Contexto de produto em `.agents/product-marketing.md`.
**Limites desta auditoria:** leitura do HTML no repositório, sem Search Console, sem crawl em produção, sem PageSpeed medido e sem dados de palavras-chave. Nenhum volume de busca foi estimado: a escolha da palavra-chave principal fica como TODO até chegarem os dados do Ubersuggest.

Severidade: **Alta** (afeta indexação, links ou uma promessa que o produto não cumpre), **Média** (afeta CTR, compartilhamento, peso ou confiança), **Baixa** (higiene), **Info** (conferido e correto).

## Resumo

As duas páginas estão bem montadas: um `h1` cada, canonical própria, hreflang recíproco com `x-default`, `lang` correto, FAQ visível igual ao JSON-LD, imagens decorativas com `alt=""` e mockups com `role="img"` e `aria-label`. Os problemas principais eram:

1. A landing em espanhol não tinha link para os guias em espanhol (`es/guias/`); só apontava para os guias em português.
2. O JSON-LD da landing pt-BR dizia `operatingSystem: "Web, Android, iOS"`, mas os aplicativos ainda não foram publicados.
3. A meta description em espanhol tinha 162 caracteres (limite do projeto: 160).
4. A copy prometia registro "sem sinal, em segundos" na seção de passos, sem dizer que isso depende dos aplicativos em validação.

Os quatro foram corrigidos. Dois pontos dependem do dono e ficaram de fora: o H1 (ver B3) e a política de privacidade (A4).

## Achados

### A. Indexação e técnico

| # | Achado | Severidade | O que fiz |
|---|---|---|---|
| A1 | `<meta name="robots" content="noindex,follow">` nas duas páginas. É intencional: o script de publicação troca para `index` no lançamento. | Info | Não alterado (linha mantida exatamente igual). |
| A2 | Canonical própria em cada página; hreflang `pt-BR`, `es` e `x-default` (para a versão pt-BR), recíproco e com autorreferência. `es` sem região é adequado porque a página atende a toda a América Latina hispânica; `og:locale` usa `es_419`. | Info | Não alterado. |
| A3 | `robots.txt` e sitemap saem de `ferramentas/publicar-site.mjs` (sitemap com `xhtml:link`). | Info | Fora do meu escopo; não alterado. |
| A4 | Não há política de privacidade nem termos, e o formulário pede nome, e-mail e empresa. Pesa em confiança (E-E-A-T) e na LGPD. O README já lista "privacidade" como pendente. | Média | **Não alterado:** é texto jurídico que precisa vir do dono. Quando existir, linkar no rodapé e no `form-legal` das duas páginas. |

### B. On-page

| # | Achado | Severidade | O que fiz |
|---|---|---|---|
| B1 | Título pt-BR com a marca primeiro (`Bopra: software de boas práticas...`). Para uma marca ainda desconhecida, `title-tags.md` recomenda a categoria primeiro e a marca no fim. A versão es já seguia esse padrão. | Média | Alterado para `Software de boas práticas e segurança alimentar \| Bopra` (55 caracteres). |
| B2 | Meta description es com 162 caracteres, acima do limite de 160. | Média | Alterada para 158 caracteres, mantendo os mesmos termos e o preço ("Acceso anticipado desde US$19/mes"). pt-BR: 156 caracteres, sem alteração. |
| B3 | O H1 ("O caderno de boas práticas que se preenche sozinho." / "El cuaderno de buenas prácticas que se llena solo.") não tem a categoria buscável ("software de boas práticas" fica no eyebrow) e é uma promessa literal que o produto não cumpre: a equipe registra, o sistema não preenche nada sozinho. | Média | **Não alterado.** É o gancho da marca, o sublinhado em SVG foi desenhado para a palavra "sozinho", e `tests/smoke.e2e.ts` espera "caderno de boas práticas" no H1. A troca é do dono e deveria esperar os dados de palavra-chave. Opções que mantêm o texto do teste: "O caderno de boas práticas que mostra o que falta." ou "O caderno de boas práticas com quem fez, quando e onde." |
| B4 | Hierarquia de títulos: um `<h4>` dentro do mockup do notebook, logo após um `h2`, pulava um nível (h2 → h4) e entrava no esboço da página. | Baixa | Trocado por `<p class="scr-title">` nas duas páginas, com o mesmo estilo em `site/landing.css`. |
| B5 | Alguns h2 dizem pouco sobre o conteúdo ("Tudo que o caderno de registros nunca fez por você", "Vamos deixar tudo claro"). | Baixa | Não alterado: é a voz da marca e o conteúdo logo abaixo é concreto. Revisar quando houver palavras-chave. |
| B6 | Open Graph: pt-BR sem `og:url`, `twitter:title` e `twitter:description`; nenhuma das páginas tinha `og:image`, então o link compartilhado saía sem imagem. | Média | Adicionados `og:url` e os campos `twitter:*` na pt-BR, e `og:image` com o ícone existente (`brand/bopra-app-icon.png`, 1024×1024, adequado ao card `summary`) nas duas. Recomendação: uma imagem de 1200×630 própria para compartilhamento. |
| B7 | Palavra-chave principal de cada página não definida. | Média | **TODO** em `.agents/product-marketing.md` ("Pendências de palavras-chave"). Não escolhi nenhuma sem dados. |

### C. Links internos

| # | Achado | Severidade | O que fiz |
|---|---|---|---|
| C1 | A landing es não tinha link para `es/guias/`. O único link de guias apontava para `../guias/` (português, normas do Brasil). Os oito guias em espanhol só eram alcançáveis pelo hreflang dos guias em português. | Alta | Adicionado "Guías" no menu principal, no menu móvel e no rodapé (`href="guias/"`, em forma de pasta), e o link da seção de normas passou a apontar para os guias em espanhol. |
| C2 | A landing pt-BR mostra 4 dos 7 guias. "Como escolher software de boas práticas" é o guia mais próximo da decisão de compra e não tem link direto. | Baixa | Não alterado: a grade foi desenhada para 4 cards e "Ver todos os guias" leva ao índice. Sugestão: trocar um card ou adicionar um link de texto para esse guia. |
| C3 | Links da página es para o portal e a demonstração levam `hreflang="pt-BR"` e "(en portugués)". | Info | Correto; não alterado. |
| C4 | Links internos em forma de pasta (`es/`, `../`, `guias/`). | Info | Mantido nos links novos. |

### D. Imagens e Core Web Vitals (HTML)

| # | Achado | Severidade | O que fiz |
|---|---|---|---|
| D1 | Imagens dos mockups de aviso (iPhone e Android, abaixo da dobra) sem `width`/`height` e sem `loading="lazy"`. O CSS já fixa o tamanho, então o risco de CLS era pequeno, mas elas carregavam logo de início. | Baixa | Adicionados `width`/`height` iguais ao tamanho do CSS, `loading="lazy"` e `decoding="async"` nas 7 imagens de cada página. |
| D2 | `bopra-mascot.png` (96 KB, 384×384) aparece no hero a 150 px e se repete a 16–20 px nos mockups. A versão celebrate tem 96 KB. | Média | **Não alterado:** os arquivos de `site/brand/` estão fora do meu escopo. Recomendação: WebP em 2× do tamanho exibido, com `<picture>` e o PNG como fallback. |
| D3 | Quatro famílias de fonte do Google Fonts (Bricolage Grotesque, Figtree, JetBrains Mono, Roboto) em CSS que bloqueia a renderização. | Média | **Não alterado:** as famílias fazem parte do design system conferido por `ferramentas/conferir-design.py`. Recomendação: medir no PageSpeed e avaliar hospedar as fontes no próprio site com `preload` só da fonte do H1. |
| D4 | O hero tem `width`/`height` e não usa lazy (correto acima da dobra); a captura Android usa `<picture>` com WebP de 640 px, dimensões e lazy; o iframe da prévia iOS é lazy. | Info | Não alterado. |
| D5 | Alt: todas as imagens têm `alt`; as decorativas usam `alt=""`; a captura Android tem `alt` descritivo, com plataforma, marca e "fictícios" (exigido por `conferir-telas.py`). | Info | Não alterado. |

### E. Dados estruturados (JSON-LD)

O JSON-LD das duas páginas foi regenerado com um `@graph` único: Organization, WebSite, WebPage, SoftwareApplication e FAQPage.

| # | Achado | Severidade | O que fiz |
|---|---|---|---|
| E1 | pt-BR: `operatingSystem: "Web, Android, iOS"` com os aplicativos não publicados. O schema não pode descrever o que o produto ainda não entrega. | Alta | Alterado para `"Web"`, e a `description` agora diz que os aplicativos estão em validação, como na página es. |
| E2 | SoftwareApplication sem `@id` e, na pt-BR, sem `url`. Não havia nó WebPage, e a FAQPage pt-BR não tinha `@id` nem `inLanguage`. | Baixa | Adicionados `@id` (`#software`, `#webpage`, `#perguntas`), `url`, `WebPage` com `isPartOf`/`about` e `inLanguage` na FAQPage. Também `applicationSubCategory` e `featureList`, só com módulos que aparecem na página. |
| E3 | O mesmo `@id` de Organization (`#org`) aparecia com `areaServed` diferente em cada página (só `BR` numa, `BR` + América Latina na outra). | Baixa | Unificado nas duas páginas (Brasil e América Latina). `logo` virou `ImageObject` com dimensões. Adicionado `contactPoint` com o e-mail que já aparece na página (o script de publicação troca o e-mail provisório). A `description` fica no idioma de cada página. |
| E4 | Ofertas sem `url`, sem região e sem indicar a cobrança mensal. | Baixa | Adicionados `url` (`#planos`), `eligibleRegion` (Brasil para BRL, América Latina para USD) e `priceSpecification` mensal (`unitCode: MON`). Os campos `price` e `priceCurrency` da oferta ficaram como estavam (o teste confere os valores em USD). |
| E5 | Disponibilidade das ofertas. | Info | pt-BR **sem** `availability`, de propósito: os preços ainda são "propostos" (`docs/planos-e-precos.md`) e o acesso é por solicitação. es mantém `PreOrder` (lista de acesso antecipado, sem cobrança). |
| E6 | FAQPage: o Google parou de mostrar rich results de FAQ em maio de 2026 (ver skill `schema`). | Info | Mantida como marcação semântica para buscadores e assistentes de IA. O texto foi gerado a partir das perguntas visíveis, então continua idêntico (o teste `testar-vercel.mjs` confere). |
| E7 | Sem `AggregateRating`/`Review` e sem `sameAs`. | Info | De propósito: não há avaliações reais nem perfis sociais. Por isso o SoftwareApplication não tem rich result no Google, o que é esperado. |
| E8 | Os guias (gerados por `ferramentas/gerar-guias.py`) declaram o publisher como uma Organization sem `@id` e com outro logo (`bopra-app-icon.png`). As landings usam `#org` e `bopra-mark.png`. | Baixa | **Não alterado** (o arquivo é de outro responsável). Recomendação: nos guias, usar `"publisher": {"@id": "https://bopra.example/#org"}` e o mesmo logo. |

### F. Copy: AI tells e frases vagas (pt-BR e es)

Só mexi no que tinha um problema claro. A voz ficou a mesma.

| # | Antes | Problema | Depois |
|---|---|---|---|
| F1 | "Cadastro rápido, registro na cozinha pelo celular e acompanhamento pelo portal. Nada se perde no caminho." | "Rápido" sem prova; "Nada se perde no caminho" é uma frase vazia. | "Você cadastra a unidade, a equipe registra na cozinha pelo celular e a RT acompanha pelo portal, com autoria e horário em cada passo." (es: mesma estrutura) |
| F2 | "Com luva, sem sinal, em segundos." | Três fragmentos seguidos; "em segundos" sem prova; registrar sem sinal só funciona nos aplicativos, que ainda não foram publicados, e esta seção não dizia isso. **Alta.** | "Nos aplicativos, em validação, dá para registrar de luva e sem sinal." (es: "En las apps, todavía en desarrollo, se puede registrar con guantes y sin señal.") |
| F3 | "Temperatura é por turno, não por dia: ..." | Contraste do tipo "não X, Y". | "A temperatura é registrada por turno: a leitura da manhã não dispensa a da tarde, e o turno sem leitura aparece como falta." |
| F4 | "pronto para a inspeção" / "listo para la inspección" | Vago, e sugere um dossiê pronto, que não existe nesta fase (`llms.txt`: sem PDF). | "para consultar na inspeção" / "para consultar en la inspección" |
| F5 | "Prévia ilustrativa — Dados demonstrativos fictícios." | Travessão em texto curto. | "Prévia ilustrativa. Dados demonstrativos fictícios." (o texto "Dados demonstrativos" é exigido por `conferir-telas.py`) |
| F6 | es FAQ: "Hoy el portal y las apps funcionan en portugués" | Dá a entender que os aplicativos já estão disponíveis. **Média.** | "Hoy el portal funciona en portugués, para clientes en Brasil, y las apps, todavía en desarrollo, también están en portugués." (o JSON-LD foi atualizado junto) |

**Conferido e mantido:**
- Os h2 em dois fragmentos ("Na mesa da gestão. Na mão de quem faz.", "Registra no celular. Confere na tela grande.") ficam dentro do limite de um por seção do `ai-tells.md` e fazem parte da voz.
- "Visitas e check-ins" e "Fichas técnicas e produção" são lidos por `conferir-promessas.py`.
- Os textos que `ferramentas/build-vercel.mjs` troca com `swap(...)` não foram tocados, então o build não precisou mudar.
- As respostas do FAQ pt-BR não mudaram. Há um acúmulo leve no fim de uma frase ("sem planilha impressa ou arquivo solto"), de baixo impacto.
- Não sobrou nenhum travessão no texto visível das duas páginas.

### G. Internacional (conteúdo)

| # | Achado | Severidade | O que fiz |
|---|---|---|---|
| G1 | A página es está traduzida por inteiro (título, descrição, headings e corpo), usa preços em USD, não tem nenhum "R$" (o teste confere) e cita normas locais (NOM-251, Resolución 2674, CAA) com links oficiais. | Info | Não alterado. |
| G2 | O vocabulário muda de país para país ("heladera" × "refrigerador", "vencimiento" × "caducidad"). A página usa a variante rioplatense em alguns pontos ("Heladera"), mas cita México e Colômbia. | Baixa | **TODO** de palavra-chave por país em `.agents/product-marketing.md`. Não alterei nada sem dados. |
| G3 | `x-default` aponta para a versão pt-BR. | Info | Mantido (a forma do hreflang e da canonical não podia mudar). |

## Arquivos alterados

- `site/index.html`: título, Open Graph e Twitter, JSON-LD, copy (F1–F5), `h4` do mockup, atributos das imagens, versão do CSS (`?v=20261027-3`).
- `site/es/index.html`: meta description, `og:image`, JSON-LD, links para `guias/` (menu, menu móvel, rodapé e seção), copy (F1–F6), `h4` do mockup, atributos das imagens, versão do CSS.
- `site/landing.css`: estilo de `.laptop .scr-title`, igual ao antigo `.laptop h4`.
- `.agents/product-marketing.md`: novo (contexto de produto, v1).
- `docs/seo/auditoria-landings.md`: este relatório.

`site/app.js`, os guias, `llms.txt`, robots e os scripts de publicação e build não foram alterados.

## Verificação

- `npm run check:site`: passa.
- `node --test ferramentas/testar-vercel.mjs ferramentas/testar-publicacao.mjs`: 13 de 13.
- `node ferramentas/build-vercel.mjs`: passa (todos os `swap(...)` encontram o texto).
- Os testes e2e (`tests/seo.e2e.ts`, `tests/landing.e2e.ts`, `tests/smoke.e2e.ts`) não foram rodados aqui; ficam com o dono.

## Próximos passos sugeridos (em ordem)

1. Política de privacidade e termos, com link no rodapé e no formulário (A4).
2. Dados de palavras-chave (Ubersuggest) e depois a decisão sobre o H1 e os títulos (B3, B7, G2).
3. Imagem de compartilhamento 1200×630 (B6) e mascote em WebP (D2).
4. Publisher dos guias apontando para `#org` (E8).
5. Medir LCP, INP e CLS no PageSpeed depois da publicação, sem `noindex` (D3).
