# Auditoria dos guias públicos (SEO, AI SEO e dados estruturados)

Data: 27/10/2026. Escopo: as 18 páginas geradas por `ferramentas/gerar-guias.py`
(9 em `site/guias/`, 9 em `site/es/guias/`: 4 guias técnicos, glossário, guia de
escolha de software, comparação papel/planilha/aplicativo e índice, em cada idioma).

Método: skills `ai-seo` (content-patterns, content-types, citations-vs-recommendations,
answer-accuracy, positioning-and-consensus, multilingual-and-commerce,
platform-ranking-factors, agent-readiness), `seo-audit` (title-tags, international-seo,
ai-writing-detection) e `schema`, instaladas em `.agents/skills/` (marketingskills, MIT).
Nenhum número regulatório novo foi acrescentado; os fatos e as fontes oficiais existentes
foram mantidos. Nenhuma busca de volume foi feita, e nenhuma é citada aqui.

Severidade: **alta** (afeta indexação, entidade ou exatidão), **média** (afeta
extração/citação ou navegação), **baixa** (acabamento).

## Achados corrigidos

| # | Sev. | Achado | O que mudou |
|---|---|---|---|
| 1 | Alta | A `Organization` dos guias (publisher/author) não tinha `@id`, então os guias e a landing descreviam o Bopra como duas entidades. O logo também era outro (`bopra-app-icon.png` contra `bopra-mark.png` na landing). | Publisher e author usam `@id` `https://bopra.example/#org`, o mesmo da landing, com o mesmo logo. Com `BOPRA_AUTOR`, `worksFor` aponta para esse `@id`. Nada de `sameAs`, porque não existem perfis oficiais. |
| 2 | Alta | Nenhum guia definia o que é o Bopra. A marca só aparecia em "Como o Bopra ajuda", com frases diferentes em cada página ("nasceu no Brasil", "é uma das opções"…). Assistentes leem o trecho isolado e precisam de uma frase de entidade estável. | Uma frase de entidade por idioma (`BOPRA_PT`, `BOPRA_ES`), alinhada ao `site/llms.txt`, abre a seção do Bopra em todas as páginas (marcador `[[BOPRA]]` no corpo). O nome é sempre "o Bopra" em português e "Bopra" em espanhol. |
| 3 | Média | Os H2 eram genéricos e se repetiam entre as páginas ("O que a norma diz", "Passo a passo", "Erros comuns"). Isolados, não dizem de que assunto tratam, e não seguem a forma das perguntas reais. | Os H2 viraram perguntas ou títulos específicos quando isso soa natural: "O que a RDC 216/2004 exige no controle de validade?", "Quais campos a planilha de temperatura deve ter?", "¿A qué temperatura debe estar un refrigerador según cada país?", "Erros comuns na etiqueta de manipulados" etc. |
| 4 | Média | Algumas seções não começavam pela resposta. Na planilha de campos de temperatura, por exemplo, havia uma tabela sem frase antes. No checklist, a diferença entre RDC 216 e RDC 275 só aparecia na tabela. | Entrou uma frase de resposta autônoma antes da tabela de campos (PT/ES) e antes da comparação RDC 216 × RDC 275. Cada frase usa só fatos que a página já trazia. |
| 5 | Média | A resposta rápida do guia de temperatura (PT) ficava vaga: dizia que "os limites numéricos devem seguir a legislação local", embora a própria página cite os valores da RDC 216/2004. | A resposta rápida passou a dar os valores da norma que já estavam na tabela (refrigerado abaixo de 5 °C, congelado a −18 °C ou menos) e continua dizendo que a faixa de cada equipamento segue a norma local e o RT. A resposta ficou dentro de 40–60 palavras. |
| 6 | Média | Não havia links contextuais. Os guias só se ligavam pela lista "Leia também", e nenhum guia apontava para as âncoras do glossário. Nove termos do glossário não levavam a guia nenhum. | O corpo dos guias ganhou links para as âncoras do glossário (PVPS/PEPS, lote, RT, Manual de Boas Práticas, POP/POES, plano de saneamiento, não conformidade, ação corretiva, verificação da eficácia, faixa/rango de temperatura) e entre guias relacionados (validade ↔ etiqueta, temperatura → comparação de meios, comparação → escolha de software, escolha de software → checklist). Nove termos do glossário passaram a apontar para o guia correspondente. Todos os links continuam relativos, e `folder_links` mantém a forma de pasta. |
| 7 | Média | No breadcrumb, a página atual aparecia como o *eyebrow* ("Validades e lotes", "Comparação"), enquanto o JSON-LD usava o H1. Os dois não batiam e o texto visível não nomeava a página. | O último item vem do título sem " \| Bopra" (ex.: "Controle de validade de alimentos manipulados") e é o mesmo no HTML e no `BreadcrumbList`. |
| 8 | Média | As páginas de comparação e de escolha de software são publicadas por um fornecedor sem dizer isso, e a descrição chamava a comparação de "neutra". Pela skill de citações, autopromoção não declarada reduz a confiança, e o critério que conta é a página ser justa. | Cada página traz uma frase de transparência ("Este guia é publicado pelo Bopra, que vende um aplicativo…"), e o texto mostra os casos em que papel e planilha bastam. As descrições (PT/ES) perderam "neutra/neutral" e continuam entre 70 e 155 caracteres. |
| 9 | Média | O `Article` não ligava a página ao `WebSite` nem declarava as fontes oficiais em dados estruturados. | Entraram `isPartOf` (`#site` de cada idioma, os mesmos `@id` das landings) e `citation` com as fontes que a seção "Fontes" já mostra. O `CollectionPage` dos índices também ganhou `isPartOf`. |
| 10 | Baixa | Havia travessões (—) no meio da prosa ("Normas estaduais — como a Portaria CVS 5/2013 — podem…", "Liste as rotinas — temperaturas… — e quem") e nos rótulos de país. A referência ai-writing-detection aponta esse uso como marca de texto de IA. | A prosa passou a usar vírgula e parênteses. Os rótulos de país ficaram "México, NOM-251…:" nas listas e "México: NOM-251…" nas tabelas. |
| 11 | Baixa | Os guias não tinham `twitter:card`, que a landing tem. | Entrou `<meta name="twitter:card" content="summary">`, como na landing. |

## Verificado e mantido

- **Títulos**: todos com 47–59 caracteres, consulta primeiro e marca no fim, únicos e
  coerentes com H1, slug e descrição. Não mudei nenhum: os slugs ficam como estão e não há
  ganho claro sem dados de CTR.
- **Descrições**: 127–154 caracteres, únicas.
- **H1**: um por página (a asserção está no gerador e no teste).
- **hreflang**: todas as páginas têm autorreferência e pares recíprocos pt-BR/es, com
  `x-default` na versão em português. A canonical é a própria página e aparece no conjunto
  hreflang, com protocolo e domínio consistentes.
- **FAQ**: o texto visível e o `FAQPage` saem da mesma lista e as respostas têm 40–60
  palavras.
- **Tabelas**: continuam sendo `<table>` reais, com `caption`, `scope` e rolagem
  acessível.
- **Freshness**: os guias mostram data de publicação e de atualização com `<time>`, e o
  JSON-LD traz `datePublished`/`dateModified`.
- **Honestidade**: conferi as afirmações sobre o produto contra "Limites desta fase" do
  `site/llms.txt`. Os guias dizem que o Bopra não imprime etiquetas, não gera PDF, tem apps
  ainda fora das lojas e ainda não tem interface em espanhol. Não há clientes, depoimentos,
  avaliações nem números inventados.

## Deixado de propósito

| Item | Por quê |
|---|---|
| `noindex,follow` em todas as páginas | Faz parte do ensaio: `ferramentas/publicar-site.mjs --indexar` troca a meta na publicação real, e os testes exigem o mesmo robots da landing. |
| `FAQPage` mantido | O Google deixou de mostrar rich results de FAQ em 2026 (skill `schema`), mas o marcado descreve conteúdo visível e outros consumidores podem usá-lo. O teste também exige FAQ ou glossário estruturado. |
| `Article` em vez de `TechArticle` | O subtipo não muda nada nos recursos do Google, e o teste procura `@type: Article`. |
| `image` do Article = ícone do app | Não existe imagem editorial própria para cada guia. Inventar uma não ajuda, e a landing também não tem `og:image`. Fica para quando houver arte. |
| `og:locale` `es_LA` | Valor aceito pelo Open Graph para espanhol latino-americano e coerente com o público. |
| Travessão nos títulos das fontes | Ali é separador bibliográfico ("RDC nº 216/2004 (Anvisa) — Regulamento…"), não prosa. |
| Link direto ao CXC 1-1969 no site do Codex | As fontes apontam para `codex.fao.org` com a instrução "Buscar «CXC 1-1969»". Não troquei por um link profundo sem conferir que ele é estável. Em espanhol, o glossário já cita uma cópia oficial em PDF. |
| Nomear concorrentes no guia de escolha | A skill sugere citar o líder da categoria com honestidade, mas não há comparação verificada com nenhum fornecedor. Inventar uma seria pior. |
| Lista "Leia também" com todos os guias do idioma | São só 8 links por página e todos são relevantes. Os links contextuais novos já indicam qual guia é o próximo. |
| `SCAA` (índice oficial do CAA) definido e não usado | É uma fonte de reserva, e o Capítulo II e o V já são citados diretamente. |
| Presença fora do site (avaliações, comunidades, imprensa) | Pela skill, isso é o que leva a ser *recomendado*, e não só citado, mas fica fora do escopo dos guias. Não criar perfis nem avaliações falsos. |

## Pendências fora do meu escopo (não editei)

1. **`site/llms.txt`, seção em espanhol**: diz "Essencial US$19/mes (1 unidad…)", mas a
   landing em espanhol e os guias usam **Esencial** e falam em "local". Sugestão:
   "Esencial US$19/mes (1 local, 3 miembros activos), Profesional US$49/mes (5 locales, 15
   miembros activos) y Red US$119/mes (20 locales, 50 miembros activos)".
2. **`site/llms.txt`, linha da comparação**: diz "comparação neutra" e "comparación
   neutral". As descrições dos guias não usam mais esses adjetivos. Sugestão: "comparação em
   sete critérios e quando cada meio de registro faz sentido".
3. Nenhuma página nova foi criada, então o `site/llms.txt` não precisa de linha nova.
