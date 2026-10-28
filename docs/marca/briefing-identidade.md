# Briefing de identidade visual: Bopra

Data: 27/10/2026. Direção aprovada pelo dono no mesmo dia: "broto no b" (ver
`site/brand/README.md`), escolhida a partir das opções que ele selecionou; a direção
"assinatura" proposta abaixo não foi adotada.
Painel de referências: capturas reais de 10 sites do setor, feitas nesta data
(fora do repositório, por serem material de terceiros).

## 1. O que a marca precisa fazer

O Bopra é o software de boas práticas e segurança alimentar para a nutricionista
responsável técnica (RT), para consultorias e para serviços de alimentação, no
Brasil e na América Latina. Ele guarda os registros que a vigilância sanitária
pede, com **quem fez, quando e em qual cozinha**.

A marca precisa ser levada a sério por três públicos ao mesmo tempo:
- a RT, que assina a responsabilidade técnica e compra o produto;
- a sócia da consultoria, que vai colocar a marca na frente dos clientes dela;
- a fiscalização, que vai ver o nome do sistema nos relatórios impressos.

E precisa funcionar onde a marca aparece de verdade: ícone de app de 60 px, aba
do navegador, cabeçalho do portal, relatório em preto e branco, etiqueta de lote,
assinatura de e-mail e o adesivo na porta da câmara fria.

## 2. O que o setor já faz (painel de referências)

| Marca | País | Código visual |
| --- | --- | --- |
| ProApp | Brasil | Logotipo minúsculo laranja, arredondado, "amigável" |
| Checklist Fácil | Brasil | Verde-escuro corporativo, discurso de IA |
| GoAudits | Reino Unido | **Visto verde** como símbolo + nome |
| PassMyKitchen | EUA | **Visto laranja** num quadrado + nome |
| FoodReady | EUA | Nome vermelho-laranja com **visto** |
| FoodDocs | Estônia | Nome azul-roxo, botões verdes |
| Crunchtime (Zenput) | EUA | Azul-marinho e salmão, título em serifa |
| Jolt / SmartSense | EUA | Nome cinza com detalhe verde |
| SafetyCulture (Mitti) | Austrália | Preto, pesado, "sistema de operações" |
| Xenia | EUA | Azul e roxo em degradê, "IA" no título |

O que se repete:
1. **O visto (✓)** é o símbolo mais usado do setor: três das dez marcas.
2. **Verde = segurança** e **laranja = comida** aparecem em sete das dez.
3. **Quase todas são só nome** (logotipo), com símbolo pequeno ou sem símbolo.
4. O discurso é de "operações", "conformidade", "inspeção" e "IA": frio e genérico.
5. Nenhuma fala da pessoa que responde pela cozinha. Todas falam do processo.

## 3. O que evitar

- Visto, prancheta, escudo, lupa e folha de checklist: são o lugar-comum do setor.
- Verde como cor principal (é a cor de todo mundo) e laranja (é a cor do ProApp,
  o concorrente direto no Brasil).
- Letra digitada numa fonte comum com um ícone ao lado: é o que as minhas 20
  tentativas fizeram, e é o que o setor inteiro faz.
- Degradê, brilho e "3D de ícone de app": envelhecem rápido e parecem feitos por IA.
- Mascote no logo principal. O Broto fica como personagem de apoio, não como marca.

## 4. O que a marca deve dizer

Em ordem de prioridade:
1. **Responsabilidade.** Alguém assina por esta cozinha. O registro tem autoria.
2. **Rigor com calma.** Não é alarme nem urgência; é rotina bem feita.
3. **Brasileira e latino-americana**, sem clichê (nada de verde-amarelo ou folha
   tropical), mas também sem parecer tradução de produto americano.

## 5. Restrições

- Nome: **Bopra**. O "B" vem de "boas práticas"; o som é curto e fácil nos dois
  idiomas.
- Cores do design system 2.0 (`design-system/tokens.json`): cobalto `#1D4ED8`,
  tinta `#0B1324`, papel `#F6F5F0`. O verde `#0B6B4C` fica reservado ao estado
  "ok" dentro do produto e **não entra no logo**.
- Tipografia do produto: Bricolage Grotesque e Figtree. O logotipo pode (e deve)
  ter letras desenhadas, mas precisa conviver com elas.
- Precisa funcionar em uma cor só, em preto, em branco sobre cobalto e com 16 px
  de altura.

## 6. Direção proposta: "A assinatura"

A ideia que nenhuma marca do setor usa e que é o centro do produto: **o registro
assinado**. A RT é quem responde; o Bopra é onde essa responsabilidade fica
registrada.

Como isso vira forma:
- **Logotipo desenhado à mão livre, em traço único**, como uma assinatura segura
  e legível: "bopra" em minúsculas, com peso uniforme (monolinear), terminais
  retos e um único gesto próprio: o "a" final termina num traço curto que
  sublinha a palavra, como a rubrica de quem assina.
- **Símbolo = a inicial.** O "b" isolado, no mesmo traço, serve de rubrica: é o
  ícone do app, o favicon e o carimbo no relatório. Sem caixa ao redor, para não
  virar "mais um ícone azul de app"; a caixa entra só onde o sistema operacional
  exige.
- **Cor:** tinta sobre papel como padrão (parece documento, não software), cobalto
  como versão de destaque, branco sobre cobalto no app.
- **Tom das aplicações:** o relatório, a etiqueta e o adesivo da câmara fria são
  desenhados junto com o logo, porque é neles que a marca é vista pela
  fiscalização.

Por que essa e não outra: ela conversa com o que o produto promete ("com quem
fez, quando e em qual cozinha"), não existe no painel, não depende de verde,
laranja nem visto, e se lê em 16 px porque é texto.

Direção reserva, se a assinatura não convencer: **"A cozinha em ordem"**, um
logotipo geométrico construído numa grade de azulejo, com o "o" de Bopra como
a única peça redonda. Mais frio e mais técnico; menos humano.

## 7. Entregas, se a direção for aprovada

1. Logotipo e símbolo desenhados em vetor (SVG), com grade de construção.
2. Versões: positiva, negativa, uma cor, horizontal e empilhada; tamanho mínimo.
3. Aplicações para avaliação: cabeçalho do site e do portal, ícone de app iOS e
   Android, aba do navegador, relatório em preto e branco, etiqueta de lote,
   assinatura de e-mail, adesivo da câmara fria.
4. Substituição no site, portal, apps, manifestos e dados estruturados, com os
   testes do e2e e do Jev rodando no fim.

## 8. Perguntas para o dono

1. O nome Bopra está fechado, ou ainda está em aberto?
2. A marca pode ter um gesto manual (assinatura) ou você prefere algo 100%
   geométrico? Isso decide entre a direção principal e a reserva.
3. Existe alguma marca, de qualquer setor, que você admira? Duas ou três
   referências do seu gosto valem mais que qualquer pesquisa.
