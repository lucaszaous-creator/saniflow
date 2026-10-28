# Identidade Bopra

Nome aprovado pelo proprietário em 04/10/2026. Verde escuro `#0b6b4c`, folha menta `#b8efbd`, branco e tipografia do produto existente.

## Marca

Aprovada pelo proprietário em 27/10/2026, na direção "broto no b": o logotipo
`bopra` em minúsculas, com os contornos da Bricolage Grotesque 800 desenhados em
vetor, e uma folha nascendo da haste do "b". O símbolo é o próprio "b" com a folha.

- `bopra-logotipo.svg`: logotipo em tinta `#0B1324` com a folha em verde `#0B6B4C`,
  para fundos claros (cabeçalhos do site, dos guias e do portal).
- `bopra-logotipo-branco.svg`: logotipo branco com a folha em `#E8EEFF`, para fundos
  escuros e cobalto (menu da demonstração, adesivos).
- `bopra-mark.svg`: o símbolo em caixa (fundo tinta, cantos arredondados), para
  favicon e ícones; `bopra-mark.png` (512) e `bopra-app-icon.png` (1024, opaco) são
  as exportações, usadas também no manifesto e no iOS.
- `bopra-simbolo.svg`: o símbolo solto, sem caixa, para o ícone adaptativo do
  Android e a tela de entrada do iOS.

As exportações são renderizadas dos SVGs pelo Chromium (Playwright); a fonte de
verdade é o vetor. O processo e o painel do setor estão em
`docs/marca/briefing-identidade.md`.

## Broto

Personagem original da Bopra: broto verde com duas folhas, braços curtos e barriga clara em forma de B. Duas imagens PNG com transparência: `bopra-mascot.png` (saudação) e `bopra-mascot-celebrate.png` (comemoração). Criadas com a ferramenta integrada de geração de imagens e copiadas para este projeto, preservando os arquivos originais. Não há dependência dos arquivos particulares do Codex na execução do site. As cópias do site foram reduzidas para 384×384 px (cerca de 95 KB cada, antes 1254 px e 0,9 MB), o dobro do maior tamanho exibido; a arte original em alta resolução fica fora do site publicado.

O componente `broto.js`/`broto.css` apresenta dicas e atalhos do próprio produto. Não interpreta dados por IA nem presta orientação sanitária. Os eventos do portal refletem ações concluídas, sem simular atividade de outros usuários. O usuário pode fechar as dicas e reduzir movimento nas preferências do sistema. O Broto não cobre texto: com texto embaixo, recolhe-se numa aba na borda da tela e, se até a aba tocaria texto, sai de vista sem sair do Tab; volta inteiro sobre área livre, com o mouse, com o foco ou com as dicas abertas. Diálogo, menu e teclado aberto o escondem por uma classe própria, sem disputar o atributo `hidden` com a página.

## Prompts das imagens

Saudação:

> Use case: stylized-concept. Asset type: production-ready transparent mascot cutout for Bopra, a Brazilian food safety and good practices app. Create one ORIGINAL friendly character called Broto, a soft rounded pear-shaped mint-green sprout creature with two small leaves on its head, large expressive dark forest-green eyes, tiny confident smile, short soft arms and feet, subtle cream belly in a rounded B-like form. It is a warm helpful little caretaker, NOT a robot, not a dinosaur, not a copy of an existing mascot. Premium contemporary 3D clay illustration, matte tactile material, soft lighting, restrained detail, commercially polished and charming to adults. Entire character shown front three-quarter, one hand gently waving, centered square composition with tight but safe padding. Palette mint #A8E6BE, emerald #0B6B4C, warm white. No clothing, no props, no text, no wordmark, no watermark, no floor, no backdrop; actual fully transparent background with clean alpha edges. One character only. This will be displayed small and animated with CSS on a minimalist white website; silhouette must read clearly.

Comemoração, editando a imagem de saudação:

> Use case: identity-preserve. Edit the referenced Bopra Broto mascot image to create its celebration pose for the same interactive website character. Preserve the EXACT same character identity, silhouette proportions, mint and emerald palette, two leaf shapes, cream B-shaped belly, matte 3D clay material and illustration quality. Change only the expression and arms: a delighted broad smile, eyes curved happily, BOTH short arms lifted in a gentle celebratory gesture. Same full-body centered framing, one character, no text, no props, no sparkle decorations, no floor. Actual fully transparent background with clean alpha edges. It must clearly match the original character as another animation state.

## Compatibilidade

A alteração visual não migra automaticamente o sandbox de um aplicativo com applicationId antigo. Bancos, cookies e identificadores antigos que sejam contratos persistentes devem ser preservados ou migrados explicitamente. O mapa e a revisão independente constam em `docs/marca-bopra.md`. O domínio público e a publicação nas lojas ainda dependem da configuração do proprietário.
