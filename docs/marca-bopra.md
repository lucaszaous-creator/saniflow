# Marca Bopra e compatibilidade

Em 2026-10-04 o proprietário escolheu Bopra e autorizou a mudança de marca.
Textos públicos, logo, e-mails, exemplos de configuração, nomes dos pacotes npm e
composição comercial usam Bopra. O mascote Broto acompanha a apresentação web.
Esta etapa é local: não houve compra de domínio, publicação, deploy nem alteração
de recursos externos da Stripe.

## Identificadores preservados

Renomear a interface não deve invalidar dados salvos, sessões, webhooks ou recibos.

| Identificador | Tratamento |
| --- | --- |
| Diretório/repositório `saniflow`, URLs reais do GitHub | Mantidos; são endereços existentes, não a marca da interface. |
| Roles `saniflow_*`, buckets `saniflow-documentos`/`saniflow-evidencias`, migrations históricas | Mantidos. Não há renomeação de tabelas, ACL, caminhos Storage ou objetos existentes. |
| Metadados Stripe `saniflowOrganization`, `saniflowCheckoutIntent`, `saniflowProvision`; IDs/chaves `saniflow-*` | Mantidos para reconciliar Customers, sessões e entregas, sem criar duplicatas. Nomes dos recursos de homologação antigos não foram alterados. |
| Cookies `__Host-sf_*`, headers `X-Saniflow-*`, métricas `saniflow_*` | Contratos técnicos preservados. Autenticação, verificações de arquivos e consumidores anteriores continuam compatíveis. |
| Compose `name: saniflow`, project_id Supabase `saniflow-local`, `SANIFLOW_API_ENV_FILE` | Mantidos para preservar projetos locais, configuração e identidade de volumes. Os exemplos de arquivo externo agora usam `/etc/bopra/`. |
| Variáveis móveis/de teste/assinatura `SANIFLOW_*`, flags Gradle `saniflow.*`, formato `.sanibk` | Mantidos; não são textos públicos e têm consumidores existentes. |
| `BOPRA_LOCAL_STATE_PATH` | Nome canônico para a fixture JSON; `SANIFLOW_LOCAL_STATE_PATH` continua aceito. Quando ambos existem, BOPRA prevalece. O caminho permanece restrito a `tmp/localhost/*.json`. Nenhum arquivo é movido ou apagado. |
| Pacotes Kotlin `br.com.saniflow`, classes internas e `SaniflowKit` | Mantidos. Android applicationId/namespace públicos passam a `br.com.bopra`, debug `br.com.bopra.debug`; o sandbox do pacote anterior continua separado. Dados ainda offline não migram automaticamente. |
| iOS | `Bopra.xcodeproj` é gerado por XcodeGen. Scheme/targets internos `Saniflow`, paths e produto `Saniflow.app` permanecem; CI foi ajustado para o projeto novo. Nenhum build iOS novo foi executado no Windows. |
| `window.SaniflowPortalApi` e chaves locais do portal | Mantidos para preservar os consumidores e estado anterior do navegador. |
| Tokens CSS `--sf-*`, tipos `CoresSaniflow` | Mantidos como contrato do design system. O nome público da fonte `tokens.json` passa a Bopra. |

Aliases novos não fazem rotação de credenciais. A migração dos IDs públicos móveis
não comprova disponibilidade desses identificadores nas lojas nem titularidade da marca.

## URLs e acesso web

`api.bopra.example`, `app.bopra.example` e `bopra.example` são placeholders
reservados, não domínios contratados. Antes da implantação, configurar URLs reais
coerentes em Auth, origens, recuperação, retorno Stripe, TLS e builds móveis.

O portal chama `/v1` na própria origem. Caddy encaminha `/v1/*` no host do portal
para a API, preservando os headers e o Host. Na API, GET/HEAD sem Origin só passam
pela validação web com `Sec-Fetch-Site: same-origin`, Referer em `WEB_ORIGINS` e
Host idêntico ao Referer. Origin presente inválido, ausência dessas provas e
mutações sem Origin são recusados; CSRF segue obrigatório em mutações. Isso não
dispensa sessão nem autorização por empresa. As leituras não alteram registros
operacionais; a sessão web pode renovar autenticação e emitir cookies/CSRF, como antes.

A prévia HTML (`/mobile-preview.html`) não aparece mais na landing desde 05/11/2026:
as telas de lá são capturas reais em WebP (`site/screens/`). Somente
`/mobile-preview.html` permite incorporação da mesma origem
(`X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`). As demais páginas mantêm
`DENY`/`'none'`. A [documentação de headers do Caddy](https://caddyserver.com/docs/caddyfile/directives/header)
descreve esses matchers; nenhuma injeção indiscriminada de Origin foi adicionada.

## Imagens, vídeo e histórico

As fontes públicas usam o símbolo em `site/brand/bopra-mark.png` (marca "broto no b", aprovada em 27/10/2026; ver `site/brand/README.md`) e
`commercial/public/bopra-mark.png`. A composição Remotion se chama `BopraComercial`
e mostra lotes no lugar de impressão. A trilha interna `trilha-saniflow.wav`
continua sendo a existente. O rebranding da fonte não exporta um vídeo novo.

`site/saniflow-mark.png`, `site/portal/saniflow-mark.png`,
`commercial/public/saniflow-mark.png`, `site/saniflow-comercial-30s.mp4`,
o pôster e capturas antigas permanecem como materiais anteriores. Não usar esses
arquivos como apresentação atual sem refazer/validar o artefato. A página inicial
removeu as referências ativas ao vídeo e às capturas iOS/checklist anteriores;
a captura Android é atualizada pelo trabalho móvel. Auditorias e validações datadas,
incluindo hashes e resultados Jev anteriores, permanecem intactas.
O estudo competitivo `docs/analise-proapp.md` e as capturas de `docs/redesign-android/`
também descrevem a fase anterior; não representam a marca nem o estado comercial atual.

## Evidência desta rodada

O Jev foi chamado de verdade pelo runner existente, com credencial externa ao
repositório, enviando somente trechos selecionados e configurações fictícias.
O [inventário inicial](rebranding-bopra-2026-10-04/inventario.json) registra o
código anterior às mudanças; o [resultado inicial](rebranding-bopra-2026-10-04/jev/lote-01-resultado.json)
classificou os cinco diagnósticos como sustentados, com confiança individual
entre 62% e 68%. Isso não é aprovação estética, segurança, completude ou prontidão
para produção; não pesquisa INPI, lojas, domínio ou serviços externos.

A [segunda revisão real](rebranding-bopra-2026-10-04/revisao-final/jev/lote-01-resultado.json),
com [trechos pós-alteração](rebranding-bopra-2026-10-04/revisao-final/inventario.json),
incluiu artefatos pré-gerados, origem/proxy e aliases. Os três diagnósticos foram
classificados como sustentados, cada um com confiança de **38%**. Essa confiança
baixa fica registrada sem ajuste; a evidência objetiva continua sendo o código
e os testes executados, e a configuração Caddy ainda exige execução própria.

Validação local após as mudanças: API **155/155 testes**, `npm run check`,
commercial `npm run lint` (ESLint + TypeScript), e checkers de telas/design/espelho
passaram. O checker exige a captura Android identificada, iframe iOS de verdade
com título/dados fictícios, link para checklist e correspondência com telas nativas.
Os testes cobrem leituras same-origin e recusas de origem/Host/Fetch Metadata,
preservação de autenticação/CSRF, isolamento entre empresas e a resposta HTTP 402
para operações sem assinatura. Docker/Caddy não estão instalados neste Windows;
a validação real da configuração Caddy continua no workflow já existente.

O [resumo da validação de código](rebranding-bopra-2026-10-04/validacao-codigo.json)
registra contagens e hashes desta execução. A [verificação da interface](rebranding-bopra-2026-10-04/validacao-ui.md)
registra o portal/site reiniciados e a prévia iOS carregada no navegador.
