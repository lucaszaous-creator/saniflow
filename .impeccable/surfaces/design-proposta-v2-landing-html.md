---
version: 1
slug: "design-proposta-v2-landing-html"
primary_target: "design/proposta-v2/landing.html"
related_targets: ["design/proposta-v2/portal.html","design/proposta-v2/app.html"]
---

# Superfície: landing da proposta v2 (design/proposta-v2/landing.html)

Modo: Persuade. Superfícies irmãs: portal.html e app.html (Operate), herdando o mesmo mundo.

Público: nutricionista RT, consultoria, cozinha institucional. Ação: começar a avaliação de 14 dias (sem cartão) ou ver planos. Prova: regras de domínio reais (faixa por equipamento, desvio sem ação vira pendência, semáforo de validade, bloqueio de encerramento de visita). Restrições: sem depoimentos, números ou clientes inventados; impressão de etiquetas fora da fase atual.

## Direction contract

THESIS: A boa prática já tem uma linguagem visual que toda cozinha conhece — a placa de sinalização de segurança. A Bopra fala nessa língua: cada estado é uma placa, cada pendência é um aviso legível a 2 m. Recusa o hero SaaS (título + subtítulo + botão ao lado de um mockup flutuante, fileira de cards iguais).

OWN-WORLD: Fundo esmalte frio #F3F5F1, campos inteiros em verde segurança #00684A / #004A33, legendas brancas. Vermelho #C4161C, amarelo #FFC20E e azul #00539F só com o significado da NBR 7195 (perigo, atenção, obrigação). Placas: cantos de esmalte (raio 14), filete interno branco inset, pictogramas em moldura geométrica (triângulo, círculo, quadrado). Archivo largo/condensado nos títulos, Atkinson Hyperlegible Next no texto, Atkinson Hyperlegible Mono em medidas e lotes.

STORY: O visitante entende em uma frase que a Bopra transforma as regras da RDC 216 em avisos que ninguém deixa passar; acredita porque vê as regras funcionando (leitura fora da faixa vira pendência na frente dele); age começando a avaliação.

FIRST VIEWPORT: Uma única placa verde ocupa a largura útil, presa por quatro parafusos, com o título em Archivo expandido. Dentro dela, à direita, um "painel de leitura" real: geladeira 2 com 7,8 °C fora da faixa 0–5 °C e o aviso amarelo "ação corretiva obrigatória". Ação primária (Começar avaliação de 14 dias) dentro da placa, embaixo do título; secundária "Ver planos".

FORM: Placa esmaltada / sinalização de segurança (candidato 3 da lista ordenada). seed:5bc5678a69b09090 (rolagem degradada, sem desafiantes).

SIGNATURE: Prisma de trivisão — mudança de estado gira a placa no eixo X, revelando a face da nova cor (verde → amarelo → vermelho), em 420 ms com desaceleração exponencial; reduzido a troca de cor instantânea com movimento reduzido.
