# Varredura de concorrentes por uso real (02/11/2026)

Pedido do proprietário: a lista de lacunas de 28/10
(`varredura-concorrentes-2026-10-28.md`) tinha funções com poucos casos de uso.
Esta varredura procura o que **clientes de verdade usam e valorizam**, com
evidência, e exclui hardware (sensores, sondas, impressoras, balanças, KDS).

## Limites da evidência

- Capterra, G2, GetApp, Software Advice e Play Store devolveram erro 403 para a
  leitura das avaliações. A evidência vem de estudos de caso dos fornecedores,
  de trechos de avaliações reproduzidos em agregadores (spotsaas, endorsal) e de
  centrais de ajuda. É mais fraca do que avaliação aberta.
- **Não confirmados nesta busca:** ProApp, VittaCheck e Nutrisoft/UAN (não
  apareceram); preços do Mitti; mudanças de 2026 em Safefood 360, Galley e Meez;
  o SULTS tem só 2 avaliações no b2bstack.
- O **Food Checker** existe e é concorrente direto: app para consultoria de
  alimentos, plano grátis e plano completo de cerca de US$ 22/mês, sem
  depoimentos no site ([foodchecker.com.br](https://foodchecker.com.br/)).

## O que eles têm com uso comprovado, e onde o Bopra está

| Função | Quem tem | Evidência de uso | Caso de uso | Bopra em 02/11 |
|---|---|---|---|---|
| Aviso automático de tarefa atrasada e de temperatura fora da faixa, com escalonamento ao gestor | ComplianceMate, FoodDocs, Jolt | Rede de frango frito: avisos "eliminated human error from manual logs" ([caso](https://www.casestudies.com/company/compliancemate/case-study/696c-improving-efficiency-at-a-growing-fried-chicken-restaurant-group)); SUME/Tallink usa lembretes semanais ([caso](https://www.casestudies.com/company/fooddocs/case-study/fooddocs-makes-you-understand-how-many-unnecessary-moves-you-can-skip)); "I love the sensors and the email notifications" ([spotsaas](https://www.spotsaas.com/product/jolt/reviews)) | Alto | Em parte: e-mail de temperatura fora da faixa, de validade e resumo da semana (Configurações); alerta local de hora em hora no Android (`notificacao/TrabalhoDeAlertas.kt`). Faltam a notificação enviada pelo servidor e o escalonamento quando ninguém resolve |
| Relatório da visita enviado ao cliente (WhatsApp ou e-mail com link) quando o checklist termina | Checklist Fácil, via Zapier e Twilio | Modelos prontos no Zapier para isso ([Zapier](https://zapier.com/templates/details/c8562134985e7fc53d90c95ced8df3394f67abbf210c5eb2e3dfac8930d76e0d), [Twilio](https://zapier.com/apps/checklist-facil/integrations/twilio/255675957/send-whatsapp-messages-via-twilio-when-new-checklists-are-completed-in-checklist-facil)) | Médio-alto no Brasil | Não tem: o cliente vê no portal, mas não recebe nada |
| Reincidência de não conformidades na carteira inteira | Checklist Fácil, Jolt, FoodDocs, Mitti | Caso Assaí, 40 mil checklists/mês: "agilizou a detecção de problemas e reincidência" ([PDF](https://checklistfacil.com/wp-content/uploads/2026/02/Checklist-Facil-CASE-ASSAI.pdf)); visão de todas as unidades no plano Lite do FoodDocs ([preços](https://www.fooddocs.com/pricing)) | Alto para consultorias | Em parte: Relatórios tem "Acompanhamento e reincidências" por unidade. Falta a reincidência por item (qual problema se repete em qual cliente) |
| Foto como prova de que a tarefa de rotina foi feita | Jolt | "photos access to our store digitally that everything was done" ([spotsaas](https://www.spotsaas.com/product/jolt/reviews)) | Médio | Foto obrigatória existe na visita; na rotina diária da equipe, a conferir |
| Implantação no mesmo dia, com suporte que acompanha | FoodDocs | COJU implantou no mesmo dia ([caso](https://www.casestudies.com/company/fooddocs/case-study/how-cojus-juice-bar-implemented-fooddocs-solution-in-no-time-independently)); Captain Grappo diz ter caído de ~2 h/dia para 5–10 min ([caso](https://www.casestudies.com/company/fooddocs/case-study/how-captain-grappo-saves-2-hours-every-day-on-food-safety-tasks)); números do fornecedor | Alto | Em parte: guia de primeiro acesso, vídeos "Como usar o Bopra" e modelo RDC 216. Faltam importar planilhas e modelos prontos por tipo de cozinha |

## Reclamações de clientes dos concorrentes (oportunidades)

- **Jolt:** implantação demorada ("initial setup / download of content to new
  devices is quite time consuming"), falhas depois de atualização, curva de
  aprendizado ([spotsaas](https://www.spotsaas.com/product/jolt/reviews),
  [endorsal](https://endorsal.io/reviews/jolt/1?rating=1)); custo alto e poucas
  integrações ([subscribed.fyi](https://subscribed.fyi/?p=64905)). Um cliente pediu
  treinamento integrado, que o Bopra já tem.
- **SafetyCulture/Mitti:** plataforma genérica de inspeção, não feita para
  segurança de alimentos ([G2](https://www.g2.com/discussions/is-safetyculture-worth-it-for-food-safety-management)).
- **FoodDocs:** US$ 99–299 por unidade/mês mais US$ 999–1.249 de implantação; IA
  só no Enterprise ([preços](https://www.fooddocs.com/pricing)).
- **Checklist Fácil:** preço só sob consulta
  ([Software Advice](https://www.softwareadvice.com/construction/checklist-facil-profile/));
  vários artigos de ajuda sobre sincronização que falha
  ([ajuda](https://solucao.checklistfacil.com/en/support/solutions/articles/70000681244-what-to-do-when-the-checklist-doesn-t-sync-)),
  evidência indireta de atrito.
- **Reclame Aqui:** sem página do Checklist Fácil nem do SULTS (não confirmado).

## Mudanças de mercado em 2026

- **SafetyCulture virou Mitti** em 11/08/2026, com agentes e assistente de IA
  ([B&T](https://www.bandt.com.au/safetyculture-rebrands-to-mitti/)); comprou a
  startup de IA Twine em abril
  ([release](https://safetyculture.com/media-releases/safetyculture-acquires-twine-to-accelerate-agentic-platform-ambitions)).
- **Digi comprou o Jolt** em agosto de 2025, por cerca de US$ 145,5 milhões, e o
  juntou à SmartSense
  ([BusinessWire](https://www.businesswire.com/news/home/20250818839282/en/Digi-Acquires-Jolt-to-Accelerate-ARR-Growth-and-Strengthen-SmartSense%E2%80%99s-Market-Leading-Offerings));
  SmartSense ONE lançado em janeiro de 2026
  ([nota](https://www.streetinsider.com/Press+Releases/SmartSense+by+Digi+Launches+SmartSense+ONE+at+NRF+2026/25834422.html)).
- **Zenput virou Crunchtime Ops Execution** em 09/02/2026
  ([Crunchtime](https://www.crunchtime.com/blog/zenput-is-now-named-crunchtime-ops-execution)).
- **Checklist Fácil se posiciona como "AI-First"** (grupo Starian), com criação
  de checklist por IA, sem data de lançamento
  ([página](https://en.checklistfacil.com/product/artificial-intelligence)).
- **América Latina:** BonApp (Chile) declarava 120 clientes e plano de entrar no
  México, dado antigo ([DF](https://www.df.cl/df-lab/innovacion-y-startups/startup-bonapp-ligada-al-dueno-de-restaurante-el-castillo-forestal-apunta)).
  Nenhum concorrente forte focado em consultoria em espanhol apareceu (não
  confirmado).

## Prioridades por uso real

1. **Avisos que sobem para o gestor:** notificação enviada pelo servidor (push e
   e-mail) e escalonamento para a RT ou o gestor quando ninguém resolve.
2. **Relatório enviado ao cliente quando a visita termina:** e-mail com link;
   WhatsApp depois.
3. **Reincidência por item na carteira:** qual problema se repete em qual cliente.
4. **Implantação em um dia:** importar planilhas e modelos prontos por tipo de
   cozinha.
5. **Apps publicados** com sincronização sólida e foto obrigatória também na
   rotina (Play: `docs/play-store.md`).

O preço público do Bopra (R$ 99, 249 e 599) já é um diferencial contra FoodDocs e
Checklist Fácil.
