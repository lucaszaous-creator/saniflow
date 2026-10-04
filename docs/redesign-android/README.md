# Android — identidade, movimento e telas internas

Esta revisão da PR #7 aplica a direção aprovada pelo usuário: branco, verde nas
ações, hierarquia compacta e navegação simples. A referência indicada foi o
[Dinzo](https://dinzo.com.br/), especialmente a organização de informações da
[tela inicial publicada](https://dinzo.com.br/v3/app/home.webp). O Saniflow usa
seu próprio logo e conteúdo operacional.

## O que mudou

- Início com saudação, conta, unidade, lotes ativos, prioridades reais e atalhos.
  Os módulos adicionais expandem na própria tela. Voltar de uma operação atualiza
  o resumo; contagens continuam calculadas dos registros disponíveis no aparelho.
- Logo existente do Saniflow no login, unidade, cabeçalhos internos e
  apresentação. Preparação usa a marca com nome. A versão ampla inclui a marca
  na navegação lateral. O ícone adaptativo do lançador usa a mesma marca S sobre
  fundo branco, incluindo a versão redonda e o suporte de máscara monocromática.
- [Padrão visual do aplicativo](padrao-visual.md) aplicado nos componentes:
  hierarquia, espaçamento, campos, busca, ícones, estados e áreas de toque.
  Operações mostram progresso real; avisos gerais têm ícone e anúncio acessível.
- Entrada gradual dos blocos do início; transições entre telas; resposta ao toque
  nos botões; seleção animada; expansão de módulos; progresso e troca de etapas.
  São animações nativas de Compose, sem troca da arquitetura para JavaScript.
- Produção em três etapas exclusivas: Produto → Prazo → Quantidade. Voltar muda
  a etapa e preserva o rascunho. Produto e regras são carregados do catálogo;
  a confirmação mostra a validade efetivamente gravada.
- Listas de validades, visitas, agenda, temperaturas, produtos, fichas, insumos,
  documentos, equipe, perdas e ações compartilham cabeçalhos, filtros e estados
  de carregamento, vazio e erro. As ações mantêm seus dados e permissões reais.
- Formulários e detalhes de produto/insumo, ficha e nova versão, checklist,
  item do roteiro, apontamento, encerramento, resfriamento, conta e unidade
  acompanham o tema. Seleções usam rótulos legíveis e organização por assunto.
- Resfriamento pede preparação e temperatura inicial. Meta e prazo são editáveis;
  4 °C e 6 h são valores iniciais configurados, sem alegação de regra normativa.
  O rascunho permanece em caso de erro. Registro e auditoria são transacionais.
- Campos, ações e rodapés respeitam a barra de navegação do Android. Trocar de
  perfil inicia uma pilha de navegação própria, mantendo o escopo estável do login
  para concluir a importação inicial.
- Observações de inspeção são salvas antes de avançar, voltar ou abrir apontamento.
  Fichas e assinaturas conservam o rascunho ao recriar a Activity; a câmera restaura
  a referência temporária da foto. O [mapa de estados](arquitetura-formularios.md)
  distingue essa retenção da persistência após encerramento do processo.
- Agenda seleciona a unidade do compromisso antes de abrir Visitas, respeitando
  acessos. Prazos inválidos são recusados. Custos de perdas respeitam o perfil.
- Apresentação de três páginas no primeiro acesso, com Agora não, conclusão
  guardada por perfil neste aparelho e reabertura em Conhecer o app.

O padrão móvel usa uma coluna; áreas amplas organizam conteúdo em colunas com
largura de leitura limitada. A navegação conserva as cinco abas. Temp. é o
rótulo visual compacto e Temperaturas permanece na descrição acessível.

As escolhas de componentes e movimento seguem os guias oficiais de
[Material no Compose](https://developer.android.com/develop/ui/compose/designsystems/material3)
e [animações de conteúdo e expansão](https://developer.android.com/develop/ui/compose/animation/composables-modifiers).

## Ambiente e resultados

Validação local em 4 de outubro de 2026, emulador Android API 36
SaniflowApi36QA, display 1284 × 2778, densidade 480, fonte 1,0.
Isso representa 428 × 926 dp na área total e a proporção solicitada do
iPhone 13 Pro Max, executando Android.

Site/API em loopback nas portas 4173/8080, com redesign-state.json persistente.
O servidor foi encerrado normalmente pelo terminal e reiniciado com a mesma base;
o SHA-256 antes/depois permaneceu
A2C774388007E20D9A8478A37AC28BF1C1723A2D2AFED8EA0603F9F4C6039972.
Sessões são revogadas ao reiniciar; nenhum registro foi apagado para esta troca.

| Verificação desta fonte | Resultado |
| --- | --- |
| API: sintaxe + suíte completa | 125 aprovados, zero falhas/exclusões |
| Oito conferências estáticas | Aprovadas; 146 Kotlin e 83 Swift |
| Android debug + release | Ambos compilados; release sem assinatura |
| Android unitários | 44 aprovados; 1 integração Supabase opt-in ignorada |
| Android lint | Zero erros; 48 avisos |
| Android instrumentados no API 36 | 18 aprovados; zero falhas/exclusões |

Os testes instrumentados incluem login pela tela, recuperação de snapshot 503,
produção nativa de 2,5 kg, registro e consulta pelo HTTP localhost, atualização
da contagem do início, isolamento, fila offline e navegação das áreas. As duas
regressões adicionais conferem observação digitada depois da resposta e ficha
com ingrediente/preparo depois de recriar a Activity, incluindo os dados no Room.

SHA-256 dos APKs desta fonte:

- Debug: `DA59C735AA4B074CA40368DC551C5E45933A2ED54423CDBA6BB49FA324044D38`.
- Release sem assinatura: `87A7D8E84EE1E13C7E39219DA5EE68EC64A416200D5D30C4F4FBB592C175BCC5`.

O [roteiro manual](roteiro-manual.json) percorreu as 28 rotas registradas e
identifica o cenário executado, correções e limites de cada passagem. As capturas
abaixo foram feitas no APK final; o [manifesto](manifesto-final.json) registra seus
hashes e distingue os checkpoints anteriores. Visitar uma rota não equivale a
testar todos os seus estados ou integrações externas.

| Captura do APK final | Conteúdo |
| --- | --- |
| [Início](home-commercial-final.png) | Acesso localhost; 4 lotes, 0 críticos, 1 equipamento |
| [Login](login-commercial-final.png) | Marca, campos, validação e acesso |
| [Apresentação 1](apresentacao1-commercial-final.png), [2](apresentacao2-commercial-final.png), [3](apresentacao3-commercial-final.png) | Primeiro uso e navegação entre páginas |
| Produção: [produto](production-step1-commercial-final.png), [prazo](production-step2-commercial-final.png), [quantidade](production-step3-commercial-final.png) | Etapas, contexto e ações |
| [Temperaturas](temperatures-commercial-final.png), [novo resfriamento](resfriamento-dialog-commercial-final.png) | Equipamentos e formulário de início |
| [Minha conta](conta-real-commercial-final.png) | Dados, unidade e sincronização |
| [Preparação](preparo-commercial-final.png), [ícone do app](launcher-commercial-final.png) | Identidade nas entradas do aplicativo |
| Fonte ampliada: [login](login-font130-commercial-final.png), [produção](production-font130-final.png) | Escala 1,3 sem perda do avanço |

[Vídeo real da apresentação](onboarding-commercial-final.mp4): 17,15 segundos,
720 × 1558, preservando a proporção do display. É uma gravação do emulador;
a resolução menor corresponde ao limite de codificação do aparelho virtual,
sem alegação de medição de fluidez/FPS.

Os resultados brutos locais estão em [instrumentados](android-instrumentados.xml)
e [resumo dos unitários](android-unitarios.json).

O teste adicional da fixture confirma que validades permite produzir/reservar
lotes, enquanto a permissão histórica etiquetagem permite a leitura dependente
do catálogo e não amplia a escrita. A fixture foi alinhada ao contrato SQL
existente; nenhuma migration SQL foi alterada nesta revisão.

As conferências estáticas verificam fonte, tokens e vínculos das prévias;
não comprovam o visual de um dispositivo. O validador das prévias foi atualizado
para reconhecer os componentes próprios de Android e iOS, preservando as
conferências de imagens, rotas e cinco abas.

## Limites e histórico

O ambiente localhost simula Auth/PostgREST/cobrança; não comprova publicação nas
lojas, pagamentos reais nem funcionamento de uma VPS. Fotos/PDFs podem ser
produzidos no aparelho, mas o servidor fixture não oferece restauração de arquivos,
convites ou recuperação por e-mail. Não houve publicação, compra de domínio ou VPS.

A rodada anterior permanece em
[validação de interface](../validacao-interface-2026-10-03/README.md).
O CI de 7915697 aprovou os sete jobs de
[Verificação](https://github.com/lucaszaous-creator/saniflow/actions/runs/37170811462),
incluindo iOS e PostgreSQL 15 com carga. São resultados daquela fonte;
esta revisão visual Android tem seus próprios resultados acima.
Não foi atribuída uma nova nota Jev a esta rodada.
