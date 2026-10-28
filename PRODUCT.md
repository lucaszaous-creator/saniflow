# Product

<!-- impeccable:product-schema 1 -->

> Registro inferido do briefing da proposta visual v2 e da documentação do repositório
> (README.md, docs/regras-de-dominio.md, docs/planos-e-precos.md, docs/marca-bopra.md).
> Não houve entrevista estruturada com a pessoa responsável; itens marcados **[a confirmar]**
> são hipóteses, não decisões.

## Platform

adaptive

Uma marca em três superfícies: site e portal web (`site/`, `site/portal/`), app Android
em Jetpack Compose (`android/`) e app iOS em SwiftUI (`ios/`). Os apps seguem as convenções
de cada sistema; o portal e a landing são web.

## Users

- **Nutricionista responsável técnica (RT)** — atende uma ou várias cozinhas, faz visitas
  técnicas com checklist, assina o que encontrou e responde pela unidade diante da
  vigilância sanitária. Trabalha em pé, dentro da cozinha, muitas vezes de luva, com
  celular na mão e pouco tempo entre um serviço e outro; no escritório, revisa o portal.
- **Consultorias** — gerenciam uma carteira de cozinhas clientes e uma equipe de RTs;
  precisam ver pendências por unidade e comparar visitas.
- **Equipes de cozinhas institucionais** (escolas, hospitais, indústrias) — registram
  temperaturas por turno, lotes e validades, baixas com motivo.

## Product Purpose

Organizar os registros de boas práticas que a RDC 216/2004 da ANVISA pede no dia a dia —
checklists de visita, temperaturas por equipamento, lotes e validades, não conformidades
com ação corretiva e verificação de eficácia, fichas técnicas com custo — com autoria,
data e unidade, para que a RT encontre em segundos o registro que sustenta cada decisão
técnica e para que o documento que a fiscalização lê não tenha lacunas.

Sucesso: nenhuma leitura fora da faixa sem ação corretiva; nenhum lote vencido sem baixa;
nenhuma visita encerrada com lacuna.

## Positioning

O produto encarna as regras de domínio das boas práticas, não só formulários: validade
secundária calculada por base de contagem (manipulação, abertura, fim do descongelamento)
e guardando a regra aplicada; semáforo de validade em quatro faixas; rotina de temperatura
por turno; desvio sem ação corretiva vira pendência; visita não encerra com item sem
resposta, NC sem foto obrigatória, apontamento sem responsável ou assinatura faltando;
score de conformidade em que N/A sai do denominador; o mesmo roteiro RDC 216 (48 itens,
12 blocos) no Android e no iOS.

## Operating Context

- Cozinhas profissionais: inox, câmaras e geladeiras com display, termômetros espeto,
  etiquetas de manipulado, mãos molhadas ou de luva, luz fluorescente, barulho,
  leitura a 1–2 m de distância.
- Visitas técnicas com assinatura; fiscalização da vigilância sanitária lendo etiquetas
  e registros.
- Apps registram sem conexão e sincronizam depois, mostrando o estado de cada envio;
  o portal precisa de conexão.
- Código de lote `L-DDMM-NN`; faixa de temperatura por equipamento (ex.: 0–5 °C), com um
  limite podendo ser aberto; leitura por turno.

## Capabilities and Constraints

- Módulos: visitas e checklists (roteiro RDC 216), não conformidades e ações, agenda,
  lotes e validades, temperaturas, documentos e fichas técnicas, equipe e unidades.
- Planos mensais por organização (propostos, a validar): Essencial R$ 99 (1 unidade /
  3 membros), Profissional R$ 249 (5 / 15), Rede R$ 599 (20 / 50); 14 dias de avaliação
  uma única vez, sem cartão; sem fidelidade.
- **Impressão de etiquetas não faz parte da fase atual.** O domínio de etiqueta existe
  (regra aplicada, validade); a impressão é futura **[a confirmar]**.
- Apps Android/iOS em validação, ainda não publicados nas lojas.
- Domínios `bopra.example` são placeholders.

## Brand Commitments

- Nome **Bopra**, sem mascote (o Broto foi retirado em 28/10/2026); a marca é o
  logotipo "broto no b" em `site/brand/`.
- Verde como cor de marca (#0b6b4c / #087F5B no sistema atual). A proposta v2 pode
  reinterpretar o verde, mas não abandoná-lo **[a confirmar]**.
- Voz: português do Brasil, direta, técnica sem jargão vazio, sem exageros comerciais.
- Identificadores técnicos legados `saniflow`/`sf-*` são contratos; não renomear.

## Evidence on Hand

- Logotipo e símbolo em `site/brand/`.
- Regras de domínio reais em `docs/regras-de-dominio.md`.
- **Não existem**: depoimentos, logos de clientes, números de uso, certificações,
  comparativos com concorrentes. Nenhuma superfície pode inventá-los; usar
  `[PLACEHOLDER]` quando a estrutura pedir esse conteúdo.

## Product Principles

1. O registro é a prova: cada ação guarda quem, quando, onde e qual regra.
2. Pendência é visível, nunca escondida: desvio sem ação, lote vencido sem baixa e
   visita com lacuna aparecem antes de qualquer outra coisa.
3. Feito para a cozinha real: luva, pressa, sem sinal, luz ruim.
4. A RT decide; o produto sugere e mostra a regra, não emite parecer técnico.

## Accessibility & Inclusion

WCAG 2.2 AA em web; alvos de toque mínimos de 56 pt (64 pt em captura com luva, conforme
`design-system/tokens.json`); suporte a Dynamic Type / escala de fonte do sistema;
movimento reduzido respeitado; estados nunca comunicados só por cor.
