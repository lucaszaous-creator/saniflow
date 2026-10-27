# Contexto de marketing de produto: Bopra

**Versão do documento:** v1
**Última atualização:** 2026-10-27

> Rascunho automático (opção 1 do skill `product-marketing`), montado a partir do repositório:
> `PRODUCT.md`, `README.md`, `site/llms.txt`, `site/index.html`, `site/es/index.html`,
> `docs/planos-e-precos.md`, `docs/marca-bopra.md`, `docs/analise-proapp.md` e `docs/regras-de-dominio.md`.
> Tudo o que o repositório não comprova está marcado **A confirmar com o dono**. Nenhum número,
> cliente, depoimento, certificação ou ranking deste documento foi inventado: quando a seção pede
> esse tipo de prova e ela não existe, o campo fica vazio e marcado.
>
> Dois mercados: **Brasil** (pt-BR, venda com avaliação) e **América Latina hispânica** (es, acesso
> antecipado, só lista de espera). Quando uma seção difere entre eles, há uma linha para cada.

## Visão geral do produto

**Uma linha:** software de boas práticas e segurança alimentar para nutricionistas responsáveis técnicas (RT), consultorias e serviços de alimentação.

**O que faz:** organiza os registros de boas práticas do dia a dia (visitas técnicas com checklist, temperaturas por equipamento e por turno, lotes e validades, não conformidades com ação corretiva e verificação da eficácia, fichas técnicas com custo, documentos e POPs, agenda, equipe e unidades) com autoria, data e unidade em cada registro. A RT encontra o registro que sustenta cada decisão técnica, e o que falta aparece como pendência.

**Categoria (a "prateleira"):**
- Brasil: "software de boas práticas", "software de segurança alimentar", "checklist RDC 216", "planilha de temperatura", "controle de validade". Termos tirados das páginas e dos guias; **o volume de busca de cada um é TODO** (ver "Pendências de palavras-chave").
- LatAm: "software de inocuidad alimentaria", "checklist BPM", "control de temperaturas", "control de vencimientos". Mesma ressalva.

**Tipo de produto:** SaaS B2B. Portal web hoje; aplicativos Android (Jetpack Compose) e iOS (SwiftUI) com código nativo, em validação, **não publicados nas lojas**.

**Modelo de negócio e preços:** assinatura mensal por organização, sem fidelidade, sem plano anual, sem custo por registro. Os três planos têm os mesmos módulos; muda a capacidade.

| Plano | Brasil (BRL/mês) | LatAm (USD/mês, preço de lançamento) | Unidades ativas | Membros ativos |
|---|---:|---:|---:|---:|
| Essencial / Esencial | R$ 99 | US$ 19 | 1 | 3 |
| Profissional / Profesional | R$ 249 | US$ 49 | 5 | 15 |
| Rede / Red | R$ 599 | US$ 119 | 20 | 50 |

- Brasil: 14 dias de avaliação por organização, uma única vez, sem cartão. Acima de 20 unidades: plano sob medida.
- LatAm: acesso antecipado; entrar na lista não custa nada e nada é cobrado ainda.
- `docs/planos-e-precos.md` chama os valores de "propostos" e "hipóteses comerciais a validar". **A confirmar com o dono:** se os preços já são definitivos para o lançamento.

## Público-alvo

**Empresas-alvo:**
- Consultorias de boas práticas / segurança alimentar com uma carteira de cozinhas clientes.
- Serviços de alimentação: restaurantes, padarias, cozinhas hospitalares, alimentação escolar, cozinhas industriais e centrais, refeitórios de empresa, hotelaria (lista da faixa de contexto da landing).
- RT autônoma que atende uma ou várias cozinhas.
- **A confirmar com o dono:** porte típico (número de unidades, faturamento), região do Brasil prioritária, e se o foco inicial é a RT autônoma ou a consultoria.

**Quem decide:**
- Nutricionista RT (muitas vezes é usuária e compradora ao mesmo tempo).
- Sócia/gestora da consultoria.
- Gestão da operação em redes com várias cozinhas.
- **A confirmar com o dono:** quem assina a compra em redes e cozinhas institucionais (compras, qualidade, dono).

**Uso principal:** manter os registros que a vigilância sanitária pede (RDC 216/2004 no Brasil; BPM/HACCP e a norma de cada país na LatAm) completos, com autoria, e sem lacunas na hora da inspeção.

**Jobs to be done:**
- Saber, ao abrir o dia, o que está fora da faixa, o que vence e qual visita tem item sem resposta.
- Provar para a fiscalização quem fez cada registro, quando, em qual unidade e com qual regra.
- Acompanhar várias cozinhas clientes sem juntar planilhas e cadernos de cada uma.

**Casos de uso:**
- Leitura de temperatura por turno, com faixa por equipamento; desvio vira ação corretiva acompanhada até a verificação da eficácia.
- Lote com validade secundária calculada pela base de contagem (manipulação, abertura, fim do descongelamento) e baixa com motivo.
- Visita técnica com o roteiro RDC 216 (48 itens em 12 blocos), N/A fora do denominador, foto na não conformidade e assinatura no encerramento.
- Ficha técnica com rendimento e custo por porção.
- Exportação de resumos em CSV.

## Personas

| Persona | Importa para ela | Desafio | O que prometemos |
|---|---|---|---|
| RT autônoma (usuária e compradora) | Não ser pega com lacuna na inspeção; tempo entre visitas | Registros espalhados em papel, planilha e WhatsApp das cozinhas | Pendências por unidade e o registro com autoria pronto para consulta |
| Sócia de consultoria (decisora) | Ver a carteira inteira; padronizar a equipe de RTs | Comparar visitas e cobrar pendências de várias unidades | Mesmo roteiro para toda a equipe, pendências por unidade no portal, acesso por perfil |
| Equipe da cozinha (usuária) | Registrar rápido, de luva, sem sinal | Caderno de temperatura esquecido no turno | Captura com alvos grandes nos aplicativos (em validação) e registro sem conexão |
| Gestão de rede (decisora / financeira) | Visão entre unidades; custo previsível | Cada unidade com um controle diferente | Preço por organização com limite claro de unidades e membros |

**A confirmar com o dono:** se existe um influenciador técnico (TI, qualidade corporativa) nas redes; nada no repositório fala disso.

## Problemas e dores

**Problema central:** os registros de boas práticas existem em papel, planilha e mensagens, sem autoria nem regra registrada; o que falta só aparece na inspeção.

**Por que as alternativas falham** (inferido do produto e dos guias "planilha, papel ou aplicativo"; **a confirmar com o dono por entrevistas**):
- Papel: sem alerta, sem cálculo de validade, difícil de consultar entre unidades.
- Planilha: não registra quem fez nem quando, e o turno sem leitura não aparece como falta.
- Aplicativos genéricos de checklist: formulário sem as regras de domínio (validade por base de contagem, N/A fora do denominador, desvio que vira pendência).

**Quanto custa a elas:** **A confirmar com o dono.** Não há dado no repositório sobre horas gastas, multas ou interdições. Não citar valores.

**Tensão emocional:** a RT responde pela cozinha diante da vigilância sanitária. A copy usa essa tensão ("Amanhã a vigilância pode chegar. O registro já vai estar pronto.").

## Cenário competitivo

**Direto:** ProApp (proappme.com.br), analisado em 25/09/2026 em `docs/analise-proapp.md` (site público e capturas do gerenciador fornecidas pelo cliente). Comunica bem dor e fluxo, tem app Android/iOS, offline, alertas, sensores, rotulagem e teste de 7 dias. A análise interna aponta como direção do Bopra a ligação entre item do roteiro, não conformidade, ação e verificação de eficácia. **Não publicar comparativo:** não existe comparativo validado (PRODUCT.md, "Evidence on Hand").
- **A confirmar com o dono:** outros concorrentes diretos no Brasil e todos os concorrentes na LatAm.

**Secundário:** planilhas (Excel/Google Sheets) de temperatura e validade; aplicativos genéricos de checklist e formulário.

**Indireto:** caderno de papel e etiquetas manuscritas; consultoria que faz tudo presencialmente sem sistema.

## Diferenciação

**Diferenciais (todos com código no repositório, conferidos por `ferramentas/conferir-promessas.py`):**
- Validade secundária calculada pela base de contagem, guardando a regra aplicada.
- Semáforo de validade em quatro faixas; lote vencido sem baixa vira pendência.
- Temperatura por turno: a leitura da manhã não dispensa a da tarde.
- Desvio sem ação corretiva vira pendência; NC só fecha com ação, responsável e verificação da eficácia.
- Visita não encerra com item sem resposta, NC sem foto obrigatória ou assinatura faltando.
- Score de conformidade com N/A fora do denominador; mesmo roteiro RDC 216 no Android e no iOS.
- Live Activity (iOS) e Live Update (Android) para leitura fora da faixa.

**Como fazemos diferente:** o produto carrega as regras de domínio das boas práticas, não só formulários.

**Por que é melhor:** o registro vira prova (quem, quando, onde, qual regra) e a pendência aparece antes da inspeção.

**Por que escolhem a gente:** **A confirmar com o dono.** Ainda não há clientes; não existe razão de escolha observada.

## Objeções

| Objeção | Resposta (baseada no que o produto já faz) |
|---|---|
| "Atende à RDC 216?" | Organiza os registros que a RDC 216 pede; os critérios de conformidade continuam com a RT e a legislação local. Não prometer "conformidade garantida". |
| "Funciona sem internet?" | Os aplicativos registram offline e sincronizam; o portal precisa de conexão; os aplicativos ainda não estão nas lojas. |
| "Imprime etiquetas?" | Não nesta fase. Registra lote, preparo, validade, conservação e responsável. |
| "Gera dossiê em PDF?" | Não nesta fase; há resumos e exportação CSV. |
| "Está em espanhol?" (LatAm) | Ainda não. A plataforma está em português; o acesso antecipado avisa quando a versão do país abrir. |
| "E meus dados?" | Dados isolados por organização, acesso por perfil e unidade, autoria e horário em cada alteração, exportação CSV. |

**Antipersona:**
- Quem precisa hoje de impressão de etiquetas, dossiê em PDF, sensores contínuos de temperatura ou app publicado na loja.
- Operação com mais de 20 unidades que espera self-service (vai para sob medida).
- Na LatAm: quem precisa de interface em espanhol agora.
- **A confirmar com o dono:** indústria de alimentos (fábrica) está dentro ou fora do foco?

## Dinâmica de troca (quatro forças)

- **Empurrão:** lacuna descoberta na inspeção; planilha sem autoria; caderno perdido. *(inferido; a confirmar com o dono por entrevistas)*
- **Atração:** pendência visível por unidade, regra de validade calculada, ação corretiva acompanhada, preço por organização visível, 14 dias sem cartão (Brasil).
- **Hábito:** papel e planilha já aceitos pela fiscalização local; equipe acostumada ao caderno.
- **Ansiedade:** migrar o histórico; equipe da cozinha não adotar; aplicativos ainda não publicados; plataforma só em português (LatAm).

## Linguagem do cliente

**Como descrevem o problema (verbatim):** **A confirmar com o dono.** Não há entrevistas nem mensagens de clientes no repositório. O único exemplo é o placeholder do formulário ("atendo 4 cozinhas e hoje uso planilhas de temperatura"), escrito pela equipe, não por um cliente.

**Como descrevem o Bopra (verbatim):** **A confirmar com o dono** (ainda não há clientes).

**Palavras para usar:**
- Brasil: boas práticas, segurança alimentar, RT / responsável técnica, nutricionista, consultoria, RDC 216, RDC 275, vigilância sanitária, visita técnica, checklist, roteiro, não conformidade, ação corretiva, verificação da eficácia, faixa, turno, lote, validade, baixa, POP, ficha técnica, unidade.
- LatAm: inocuidad alimentaria, buenas prácticas de manufactura (BPM), HACCP/APPCC, Codex Alimentarius, POES, PEPS, no conformidad, acción correctiva, vencimiento, lote, heladera/refrigerador (varia por país), responsable técnico/profesional responsable, NOM-251 (MX), Resolución 2674 (CO), Código Alimentario Argentino.

**Palavras para evitar:**
- "Conformidade garantida", "aprovado pela Anvisa", "certificado": não existem e transferem a responsabilidade técnica.
- "Inteligência artificial", "sensores", "dossiê em PDF", "impressão de etiquetas": não fazem parte desta fase.
- "Clientes", "milhares de cozinhas", "líder", "nº 1": sem prova.
- Superlativos de marketing e travessões como pausa (ver `copywriting/references/ai-tells.md`).
- `saniflow`/`sf-*` em texto público (contratos técnicos internos, não marca).

**Glossário:**

| Termo | Significado |
|---|---|
| RT | Responsável técnica (nutricionista que responde pela unidade) |
| Unidade | Cozinha / ponto de operação; conta no limite do plano |
| Membro ativo | Pessoa com login na organização, incluindo o administrador |
| Base de contagem | Evento que inicia a validade secundária (manipulação, abertura, fim do descongelamento) |
| Faixa | Intervalo de temperatura aceito por equipamento (ex.: 0 a 5 °C) |
| NC | Não conformidade |
| Lote | Código `L-DDMM-NN` do preparo |
| Broto | Mascote da marca |

## Voz da marca

| Atributo | Significa | Não significa | Linha real da copy |
|---|---|---|---|
| Direta | Diz o que o produto faz, com o dado concreto | Seca ou burocrática | "Desvio sem ação vira pendência. Só fecha com ação, responsável e verificação da eficácia." |
| Técnica sem jargão vazio | Usa o vocabulário da RT (RDC 216, faixa, base de contagem) | Siglas sem explicar, "solução robusta" | "Roteiro RDC 216 inteiro: 48 itens em 12 blocos, e N/A sai do denominador." |
| Honesta sobre a fase | Diz o que ainda não existe | Pedir desculpas ou esconder em letra miúda | "Impressão de etiquetas não está incluída nesta fase." |
| Do chão da cozinha | Luva, turno, sinal ruim, fiscal na porta | Fofa ou genérica | "Botões grandes na captura: dá para registrar de luva, com a mão molhada." |

**Tom por contexto:**
- Suporte: passo a passo, nome do menu exato ("Equipe e membros → Cadastrar membro").
- Lançamento: o que entrou, para quem, e o que ainda não entrou.
- Erros: diz o que aconteceu e o próximo passo; nunca culpa a pessoa.
- Vendas: preço visível, limite claro, sem pressão; sem comparativos não validados.
- Social: **A confirmar com o dono** (não há perfis sociais no repositório).

**Termos nossos:** Bopra, Broto, "o registro é a prova", "pendência visível".

**Nunca usar (e por quê):** depoimentos, logos ou números inventados (PRODUCT.md proíbe; usar `[PLACEHOLDER]` se a estrutura pedir); "atende integralmente à legislação" (a RT decide, o produto sugere).

## Provas

**Métricas:** nenhuma. **A confirmar com o dono** quando houver uso real.
**Clientes:** nenhum publicável. **A confirmar com o dono.**
**Depoimentos:** nenhum. **A confirmar com o dono.**
> [PLACEHOLDER: depoimento real, com nome, função e cozinha, autorizado por escrito]

**Temas de valor e a evidência que existe:**

| Tema | Prova disponível |
|---|---|
| Regras de domínio, não formulário | `docs/regras-de-dominio.md`; núcleo Kotlin/Swift com testes |
| Mesma regra nos dois aplicativos | `ferramentas/conferir-espelho.py`, `conferir-promessas.py` |
| Rastreabilidade | Autoria, data e unidade em cada registro (portal e domínio) |
| Transparência de preço | Planos publicados nas duas landings e no `llms.txt` |

## Metas

**Meta de negócio:** **A confirmar com o dono** (ex.: primeiras organizações pagantes no Brasil; tamanho da lista de espera LatAm).
**Ação de conversão:**
- Brasil: "Solicitar acesso de avaliação" (formulário abre o e-mail com a mensagem pronta; a equipe cria o espaço da organização para os 14 dias).
- LatAm: "Unirme al acceso anticipado" (mesmo mecanismo, com país).
**Métricas atuais:** nenhuma; o site está com `noindex` até o lançamento. **A confirmar com o dono:** ferramenta de analytics e metas de conversão.

## Pendências de palavras-chave (TODO)

- **TODO (dados do Ubersuggest):** escolher a palavra-chave principal de cada landing. Candidatas tiradas da copy atual, **sem volume conhecido**:
  - pt-BR: "software de boas práticas", "software de segurança alimentar", "sistema de boas práticas para nutricionista", "checklist RDC 216".
  - es: "software de inocuidad alimentaria", "checklist BPM", "software HACCP", "control de temperaturas restaurante".
- **TODO:** decidir por país hispânico qual termo usar ("heladera" x "refrigerador", "vencimiento" x "caducidad", "inocuidad" x "seguridad alimentaria") a partir do volume por país.
- **TODO:** depois dos dados, revisar título, meta description e H1 das duas landings (ver `docs/seo/auditoria-landings.md`).

## Anúncios pagos

Não se aplica por enquanto: não há campanhas no repositório. **A confirmar com o dono.**

## Aprendizados

*Decisões e lições testadas. Mais novas primeiro. Até cerca de 20 entradas ativas.*

| Data | Aprendizado | Evidência | Vale para | Status |
|---|---|---|---|---|
| 2026-10-27 | A página não promete o que só os aplicativos fazem (offline, luva) sem dizer que eles estão em validação | Decisão registrada em PRODUCT.md e `site/llms.txt` ("Limites desta fase") | Toda copy | active |

## Changelog

*Mais novas primeiro. Uma linha por revisão: o que mudou e por quê.*
- v1 (2026-10-27) — Contexto inicial, rascunhado do repositório para Brasil e América Latina; lacunas marcadas "A confirmar com o dono".
