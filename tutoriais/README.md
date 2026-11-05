# Vídeos "Como usar o Bopra"

Vídeos de cerca de 50 s que ensinam a usar o portal, área por área. Eles aparecem em
**Treinamentos > Como usar o Bopra** (`site/portal/tutoriais.js`), com legenda,
capítulos clicáveis e o botão "Fazer agora", que abre a área do vídeo e o guia passo a
passo dela (`site/portal/guia.js`).

Nada aqui é desenhado à mão: as telas foram capturadas no portal com dados fictícios,
a narração é sintetizada e a montagem é uma composição do Remotion.

**Pendente:** o portal não tem mais modo de demonstração (05/11/2026), e
`capturar.mjs` ainda abre `portal/index.html?demo=1`. Antes de produzir de novo, ele
precisa subir o servidor local (`api/scripts/localhost-server.mjs`), entrar com a conta
local e servir os dados de exemplo pela rota do snapshot, como
`tests/apoio/previa-dados.ts`. Os vídeos já publicados continuam valendo.

## Catálogo

23 vídeos em quatro trilhas (a ordem e os textos estão em `roteiros.mjs`):

- **Primeiros passos:** Tour do painel, Unidades, Equipe e acessos, Configurações.
- **Rotina da responsável técnica:** Rotinas e check-ins, Não conformidades, Plano de ação, Ocorrências, Agenda, Relatórios, Mural, Clientes e contratos.
- **Segurança alimentar:** Validades e lotes, Temperaturas, Documentos e POPs, Plano APPCC, Alérgenos, Manual e POPs, Legislação, Recolhimento.
- **Produção e equipe:** Fichas técnicas, Fornecedores, Cursos da equipe.

## O que cada arquivo faz

| Arquivo | Papel |
| --- | --- |
| `roteiros.mjs` | Um roteiro por vídeo: falas, capítulos, o que fazer no portal antes de cada captura, o controle em foco e o texto do balão. |
| `capturar.mjs` | Abre o portal de demonstração num Chromium de 1600 × 900 (densidade 2, em pt-BR) e grava `public/<id>/cena-N.png` e `roteiro.json`. |
| `narrar.py` | Narra cada cena com o Kokoro (voz `pm_alex`), frase por frase, e grava `fala-N.wav` e `manifesto.json` com o tempo de cada frase. |
| `src/` | A composição do Remotion: abertura, câmera que aproxima o foco, contorno, cursor, balão numerado e o resumo em cartão escuro. Cores e fontes do `design-system/`. |
| `renderizar.mjs` | Renderiza o MP4 (H.264) e o WebM (VP9), a capa e as legendas (`.vtt`) em `site/portal/tutoriais/`, e atualiza `site/portal/dados/tutoriais.json` (duração e capítulos). |
| `produzir.sh` | As três etapas em sequência. |

## Preparar a máquina (uma vez)

```bash
cd tutoriais && npm ci
```

```bash
python3 -m venv .venv && .venv/bin/pip install kokoro-onnx soundfile numpy
```

- Node 22.18 ou mais novo (o `renderizar.mjs` lê `src/tempo.ts` direto).
- O Playwright com Chromium (`require('playwright')`); no ambiente de nuvem ele já vem
  instalado e basta `NODE_PATH=$(npm root -g)`.
- O modelo do Kokoro (cerca de 350 MB) é baixado por `narrar.py` na primeira vez, em
  `tutoriais/.modelos/` (fora do Git).

## Produzir

```bash
NODE_PATH=$(npm root -g) PYTHON=tutoriais/.venv/bin/python tutoriais/produzir.sh
```

Para refazer só um vídeo, passe o id: `tutoriais/produzir.sh validades-e-lotes`. Cada
vídeo leva uns 3 minutos para renderizar. Depois, confira:

- a duração (perto de 50 s) que o `renderizar.mjs` imprime;
- alguns quadros do vídeo (o foco e o balão no lugar certo);
- a suíte `tests/tutoriais.e2e.ts`.

## Escrever um vídeo novo

1. Acrescente o roteiro em `roteiros.mjs` (copie um existente). Use frases curtas: cada
   frase vira uma legenda. Uns 600 caracteres de fala dão os 50 s.
2. `area` é a rota do portal (`lots`, `temperatures`…). O vídeo só aparece para quem tem
   essa área no perfil, e o "Fazer agora" abre essa área com o guia.
3. Rode `produzir.sh <id>` e confira como acima. Se o locutor pronunciar mal uma sigla,
   acrescente a troca em `PRONUNCIA`, no `narrar.py`.

## Voz e licenças

- Kokoro-82M: modelo e vozes sob Apache 2.0, roda local, sem custo por vídeo.
- As vozes pt-BR do Piper não servem: são ajustadas a partir de um conjunto de dados com
  licença só de pesquisa (Blizzard 2013, Lessac).
- Fontes: Bricolage Grotesque e Figtree (OFL), em `public/fontes/`.
- A trilha de fundo é a original do comercial (`commercial/generate-bed.cjs`).

## Peso

Cada vídeo publicado soma de 6 a 11 MB (MP4 + WebM), uns 180 MB no catálogo inteiro. O MP4 serve ao Safari e ao Chrome;
o WebM, aos navegadores sem H.264, como o Chromium do e2e. Com muitos vídeos, vale
publicá-los fora do repositório (armazenamento de objetos) e manter aqui só o catálogo.
