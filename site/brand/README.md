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

## Sem mascote

O mascote Broto, o widget de dicas (`broto.js`/`broto.css`) e as imagens
`bopra-mascot*.png` foram retirados em 28/10/2026, a pedido do proprietário. A
identidade fica no logotipo e no símbolo acima; `tests/sem-broto.e2e.ts` confere
que o site e o portal não voltam a mostrá-lo.

## Compatibilidade

A alteração visual não migra automaticamente o sandbox de um aplicativo com applicationId antigo. Bancos, cookies e identificadores antigos que sejam contratos persistentes devem ser preservados ou migrados explicitamente. O mapa e a revisão independente constam em `docs/marca-bopra.md`. O domínio público e a publicação nas lojas ainda dependem da configuração do proprietário.
