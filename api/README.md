# API Saniflow

Serviço Node/Fastify que liga os clientes ao Supabase. O navegador e os aplicativos usam a chave pública junto com a sessão individual. O cliente principal de REST/Storage recusa chaves administrativas. O cadastro de membros pode usar um cliente Auth Admin separado, limitado às rotas administrativas de usuários e habilitado somente por configuração do servidor.

## Rotas

Arquivos do acervo: `POST /v1/portal/documentos/:id/arquivo` recebe `{nome, conteudo}`
(PDF em base64, até 10 MB), e `POST /v1/portal/documentos/:id/download` recebe `{}`.
Ambos exigem sessão web, origem autorizada e CSRF. O vínculo do caminho retornado
ao documento usa a rota versionada de alteração. Veja
[armazenamento de documentos](../docs/arquivos-de-documentos.md).

O Android baixa o PDF por `GET /v1/documentos/:id/arquivo`, autenticado por bearer.
A resposta binária contém `X-Saniflow-File-Revision` para conferir a revisão antes
de persistir a cópia offline; permissões de documento e Storage são aplicadas
usando a sessão do usuário.

Recuperação de acesso: `POST /v1/web/acesso/recuperar` recebe `{email}` e
`POST /v1/web/acesso/redefinir` recebe `{tokenHash, senha}`. Os endpoints exigem origem
web autorizada, têm limite de tentativas e não devolvem tokens de sessão.
Veja [configuração de recuperação](../docs/recuperacao-de-senha.md), incluindo o template
obrigatório do Supabase e a variável `PASSWORD_RECOVERY_URL`.

Evidências de visitas: `POST /v1/anexos/:id/arquivo` recebe
`{unidadeId, visitaId, tipo: "image/jpeg", capturadoEmMillis, sha256, conteudo}`
com JPEG em base64, até 5 MiB e 25 megapixels. `GET /v1/anexos/:id/arquivo`
baixa os bytes aprovados com `X-Saniflow-File-Revision`. Ambos usam bearer.
`EVIDENCE_DATABASE_URL` exige a role dedicada `saniflow_evidence_validator`.
O servidor valida os bytes e aprova o caminho atual; retries preservam o ID
e recusam conteúdo diferente. Antes do vínculo, só o ator lê o arquivo aprovado;
os demais exigem vínculo em resposta/NC de visita autorizada. Uploads diretos
sem aprovação continuam privados em quarentena.

### Fichas técnicas e revisões

Portal e Android enviam `ficha_tecnica` com `nome`, `unidadeId`, `versao`, `porcoes`,
`rendimento: {valor, unidade}`, `ingredientes`, `modoDePreparo`, `utensilios` e dados de conservação.
`produtoId` é opcional. Cada revisão usa outro UUID, operação `criacao`, versão base de sincronização
zero e `substituiVersao` apontando para a ficha anterior; `versao` é a versão culinária, incrementada em um.
A migração recusa atualização destrutiva da ficha e referências de outra organização ou unidade.
Ingredientes aceitam quantidade bruta, unidade, fator de correção e observação. Passos preservam
`pontoCritico`; no editor, o prefixo `[CRÍTICO]` representa essa marcação.

O portal recebe dados de edição apenas para perfis com acesso a custos. Produtos usam a maior
versão vinculada, com desempate determinístico por UUID. Alterações da migração ainda precisam
ser aplicadas e verificadas no Supabase antes do uso em produção.

### Endpoints

| Rota | Cliente | Função |
|---|---|---|
| `GET /health` | monitoramento | estado do processo sem informação de configuração |
| `GET /ready` | monitoramento | disponibilidade de Auth e estruturas necessárias do banco; retorna 503 quando indisponível |
| `POST /v1/acesso/entrar` | Android/iOS | autentica e devolve o contrato móvel `{token, expiraEmMillis, profissionalId, nome, registroProfissional, perfil, renovacao}` |
| `POST /v1/acesso/renovar` | Android | troca o refresh token por uma sessão rotacionada |
| `POST /v1/acesso/sair` | Android | revoga a sessão e o refresh token quando a rede permite |
| `POST /v1/sincronizacao/alteracoes` | Android/iOS | aplica lote versionado e devolve `{aceitos, recusados}` |
| `POST /v1/sincronizacao/trilha` | Android/iOS | envia eventos de auditoria append-only |
| `GET /v1/sincronizacao/snapshot` | Android/iOS | baixa registros, unidades e memberships autorizados com bearer |
| `POST /v1/web/acesso/entrar` | navegador | autentica e grava a sessão em cookies `HttpOnly`, `Secure` e `SameSite` |
| `GET /v1/web/acesso/sessao` | navegador | restaura/renova a sessão sem devolver JWT ao JavaScript |
| `POST /v1/web/acesso/sair` | navegador | revoga e apaga os cookies após validação CSRF |
| `GET /v1/portal/snapshot` | navegador | carrega o escopo permitido para a carteira autenticada |
| `POST /v1/portal/alteracao` | navegador | aceita uma alteração autenticada, versionada e auditada |

`POST /v1/portal/alteracao` recebe um único objeto sem `autorId`:

```json
{
  "id": "UUID da alteração",
  "entidade": "produto",
  "registroId": "UUID do registro",
  "tipo": "ATUALIZACAO",
  "corpo": "{\"unidadeId\":\"UUID\",\"nome\":\"Produto revisado\"}",
  "criadaEmMillis": 1780000000000,
  "versaoBase": 3
}
```

`versaoBase` pode ser omitida, nula ou zero para criação; atualização e exclusão
exigem a versão atual recebida no snapshot. A API exige cookie de sessão,
`Origin` permitido e `X-CSRF-Token`, valida o objeto com o mesmo sanitizer do sync móvel e
injeta o autor autenticado no contrato de sync. Também substitui `autorId`, `autorNome` e
`autorRegistro` quando esses campos de negócio aparecem no corpo JSON. Sucesso retorna HTTP 200 e
`{"aceitos":["UUID da alteração"],"recusados":[]}`. Conflito de versão retorna HTTP 409 com o
mesmo shape; por exemplo `{"aceitos":[],"recusados":[{"id":"UUID da alteração",
"motivo":"VERSAO_CONFLITANTE","versaoNoServidor":4}]}`. Permissão negada retorna HTTP 403;
outras recusas semânticas retornam HTTP 422. O RPC grava o registro e acrescenta evento
append-only idempotente na mesma transação.

Para `resposta_de_visita`, `registroId` conserva o `itemId` do contrato móvel. O banco
normaliza as chaves legadas `rdc216-01` a `rdc216-48` para UUIDs determinísticos antes de
aplicar o índice UUID e a trilha de auditoria.

No portal, `nao_conformidade` também guarda a ação corretiva associada:
`acaoCorretiva`, `situacaoAcao` (`PENDENTE`, `EM_ANDAMENTO`,
`EM_VERIFICACAO` ou `CONCLUIDA`), `execucaoDescricao`, `execucaoEmMillis`, `resultadoEficacia`,
`verificacaoDescricao` e `verificacaoEmMillis`. Uma conclusão exige ação e
execução descritas, resultado eficaz, evidência de verificação e perfil de
responsável técnica/nutricionista. Resultado ineficaz retorna a etapa para
`EM_ANDAMENTO` e mantém a ocorrência aberta. Essas regras ficam no RPC, não
apenas nos formulários do navegador.

`insumo` usa o módulo `fichas` e fica vinculado a uma unidade. O corpo versionado
contém `nome`, `precoCentavos`, `precoPorQuantidade`, `precoPorUnidade`,
`composicaoPor100` (as dez chaves nutricionais abreviadas do domínio),
`densidade`, `alergenicos`, `podeConter`, `origemDaComposicao`,
`referenciaDaComposicao` e `transgenico`. O RPC valida preço, unidade, densidade
e composição antes de incluir a linha no snapshot compartilhado com Android e web.
No snapshot móvel e na projeção do banco, campos financeiros são removidos
recursivamente para perfis sem permissão de custo, com `custoOculto: true` no insumo; o cliente pode
consultar composição e alergênicos sem receber os valores de compra.

## Desenvolvimento

1. Copie `.env.example` para `.env` e configure o URL do projeto Supabase e `SUPABASE_PUBLIC_KEY` pública (publishable/anon). Nunca configure `SUPABASE_SERVICE_ROLE_KEY` nem use uma chave administrativa no cliente principal.
2. Aplique as migrações com o Supabase CLI usando `--workdir ../infra` nesta pasta.
3. Execute `npm install` e `npm start`.

O portal web chama `https://api.saniflow.com.br`; em desenvolvimento, altere temporariamente `API_BASE` em `site/portal/portal-api.js` para o host local.

## Segurança e implantação

- Os caminhos `/v1/web/*` aceitam apenas origens listadas em `WEB_ORIGINS`; cookies são host-only e o navegador nunca recebe tokens.
- Escritas via cookie exigem token CSRF de dupla submissão e origem permitida. CORS é restrito às origens do painel.
- A edição de portal usa `apply_portal_change`, que delega validação de entidade, versão e módulos ao `apply_sync_batch`; gravação e evento auditável pertencem à mesma transação PostgreSQL.
- As rotas móveis validam o bearer token no Auth e executam RPCs como o usuário autenticado. O banco deriva ator e organização das memberships; os campos de identidade enviados pelo cliente não concedem acesso.
- `account_context()` resolve perfil e organização de forma atômica. Leituras de
  registro usam `accessible_synced_records`; o banco também mascara custos no
  snapshot e restringe histórico/auditoria a gestores técnicos.
- RLS e RPCs exigem uma sessão existente e não expirada em `auth.sessions`,
  bloqueando o JWT depois da revogação. Esse controle precisa de homologação no Auth real.
- PDFs exigem `DOCUMENT_DATABASE_URL` com a role dedicada `saniflow_document_validator`.
  A API valida o PDF antes de aprovar o objeto; a role só executa aprovação e não
  consulta tabelas. Upload direto sem aprovação fica em quarentena, com cota por organização.
- Cobrança Stripe usa `STRIPE_DATABASE_URL` com `saniflow_billing_worker`, separada
  da sessão do usuário e da aprovação de documentos. A configuração e homologação
  sandbox seguem o [plano Stripe](../docs/integracao-stripe.md).
- Lotes têm tamanho limitado, validação e limites de requisição. A instância precisa ficar atrás do TLS e da borda de rate limiting/WAF da hospedagem.
- Recuperação de senha, arquivos PDF do acervo, unidades e acessos por unidade têm rotas implementadas. Precisam de homologação com Supabase; convites e criação inicial de organização/conta continuam fora desse fluxo.
- Não há projeto Supabase, credenciais de produção nem DNS configurados neste repositório; portanto, não existe ainda endpoint disponível para contas reais.

## Verificação de produção — 03/10/2026

Execute `npm ci --ignore-scripts`, `npm run check` e `npm test`. Os testes usam
Auth simulado e cobrem contratos HTTP, cookies, CSRF, configuração e limites;
não substituem testes de RLS, Storage ou autenticação real. O CI também executa
`npm audit --omit=dev --audit-level=high`.

A API exige URL HTTPS em produção e chave `sb_publishable_*` ou JWT de papel
`anon` em `SUPABASE_PUBLIC_KEY`; chaves administrativas são recusadas nesse cliente. Respostas têm `Cache-Control:
no-store`. `TRUSTED_PROXIES`, quando necessário, deve conter somente os IPs/CIDRs
dos proxies controlados; primeiro restrinja a entrada de rede ao proxy. Nunca
confie em um cabeçalho encaminhado por qualquer origem. O limitador atual guarda
contadores por processo; múltiplas réplicas precisam de proteção compartilhada.

`/health` verifica somente que o processo responde. O servidor limita o recebimento
e a execução do handler a 30 segundos. Chamadas externas usam prazo de 10 segundos
e o sinal de cancelamento da requisição. SIGTERM/SIGINT encerram o Fastify com prazo de 15 segundos.
`/ready` verifica Auth e o contrato de estruturas do banco sem divulgar configuração.
Monitoramento no ambiente e ensaios de recuperação ainda são necessários.

Consulte a [auditoria de produção](../docs/auditoria-producao-2026-10-03/relatorio.html)
para o histórico e os critérios de aceite. A exposição de custos reproduzida
na primeira rodada foi corrigida e seus testes passaram. As alterações locais
não liberam produção.

### Portal em localhost

Execute `npm run local:simulado` nesta pasta. Abre o portal em
`http://localhost:4173/portal/` e a API em `http://localhost:8080/health`.
A conta fictícia é `teste@example.invalid`, senha de teste `LocalTeste123!`.
O script usa a API real com respostas Auth/REST simuladas e não envia chamadas
ao Supabase. Persiste unidades, membros, permissões, registros, assinatura fictícia
e auditoria em `tmp/localhost/state.json`. Senhas usam scrypt com salt individual;
tokens ficam somente em memória, e o reinício exige novo login. Permite criar
contas individuais, editar perfil/acessos, desativar e reativar pela área Equipe.
Não valida Auth/PostgREST reais, entrega de e-mail, pagamento ou anexos externos.
Pare com Ctrl+C.

### Gestão de membros

`GET /v1/portal/membros` retorna `modo`, `cadastroDisponivel`, `membros`, `uso`
e `limites`. Cada membro contém `id`, `nome`, `email`, `perfil`, `ativo`, `versao`
e `unidades: [{unidadeId, modulos}]`. Gestores técnicos podem administrar a equipe;
cozinha e cliente recebem os módulos/unidades autorizados, e cliente é somente leitura.
Gestores têm acesso a todas as unidades mesmo sem vínculos específicos.

`POST` recebe `operacaoId` UUID, `nome`, `email`, `senha` inicial (12–128 caracteres),
`perfil` e `unidades`. `PATCH /v1/portal/membros/:id` recebe `operacaoId`,
`versaoBase`, `nome`, `perfil`, `ativo`, `unidades`; redefinição administrativa
de `senha` existe apenas na fixture local. No Supabase o titular usa recuperação
de acesso. E-mail não é alterado por esse formulário. As mutações exigem sessão,
origem aprovada e CSRF; erro de permissão é 403, versão/limite/último gestor é 409.
Operações repetidas conservam o resultado, sem consumir uma segunda vaga.

Em produção aplique `20261003023000_member_administration.sql`, configure os preços
privados conforme [infra/Supabase](../infra/supabase/README.md) e, para criação,
`SUPABASE_AUTH_ADMIN_KEY` (`sb_secret_*` ou JWT administrativo compatível).
Sem esse segredo o cadastro fica explicitamente indisponível; leitura/edição
continuam usando JWT individual e RPCs com autorização no banco. O cliente Admin
somente cria/consulta o UUID reservado pelo banco; app metadata administrativo
com organização/operação/nonce deve coincidir para finalizar. Contas Auth pendentes
mantêm a vaga até recuperação pela mesma operação; não há exclusão automática
entre serviços. Não é enviada mensagem de convite: o gestor entrega a credencial
inicial por um canal acordado com o titular. Nenhuma conta externa foi criada nos testes.

Limites incluem os membros ativos, inclusive gestores: Essencial 1 unidade/3 membros,
Profissional 5/15 e Rede 20/50. Desativar libera vaga; reativar verifica capacidade.
A API impede desativar/rebaixar o último gestor e protege nome/sessões globais
de contas vinculadas a outra organização.

Para testar SQL real separadamente, na raiz do projeto execute
`python ferramentas/testar-postgres-local.py --load-mixed --profile --compare-load-validation --api-hook api/scripts/test-api-postgres.mjs`.
No checkpoint `8d39d8a`, o CI PostgreSQL 15.19/Linux com 2 CPUs passou
em **252 verificações SQL e 64 casos HTTP/PG**. A carga mista usou 20 organizações,
200 unidades, 100 mil registros e 50 usuários (17 nutricionistas, 17 clientes,
16 cozinha). p95 SQL: 1777/1814 ms; HTTP: 3558 ms, dentro dos alvos de 2 s/5 s.
Não foram detectados erros, vazamentos ou divergência financeira/nutricional.
Auth/PostgREST são simulados nesse benchmark. Os registros de carga são
principalmente insumos; capacidade da VPS, escrita prolongada e anexos não estão homologados.

Na comparação com o mesmo código/hardware/dataset, o medidor legado marcou
p95 SQL 2017,960 ms na primeira fase (17,960 ms acima do alvo) e 1723,823 ms
na fase aquecida. A alteração da verificação JSON do harness não é ganho de
desempenho do produto; primeira rodada não significa cache frio de disco.

Separadamente, Supabase completo **em localhost no Linux do CI** passou em
**70 cenários**, incluindo GoTrue/PostgREST/Storage reais e Ktor Android obrigatório,
JPEG/PDF, isolamento, conflitos, refresh, revogação e gravação do portal. Sucesso
Ktor exige 1 teste/0 skips pelo guard versionado; o JUnit bruto não foi exportado.
Android e SwiftUI compilaram; SwiftUI 43, SwiftKit 161 e Kotlin core 195 testes passaram.
OSV consultou 130 coordenadas Maven sem achados; Trivy API/Caddy teve 0 HIGH/CRITICAL,
com filtro restrito a essas severidades. Keychain real, câmera, impressoras,
distribuição assinada, SMTP e implantação exigem homologação. Nenhum Supabase remoto foi alterado.

Evidências: `docs/auditoria-producao-2026-10-03/rodada-19/ci8d39d8a/`.
O relatório registra os 19 controles, 36 achados e gates externos; Jev final
sustentou os 7 diagnósticos, com confiança de 86–95%, sem comprovar 90% em tudo.

Na raiz:

```powershell
python ferramentas/testar-postgres-local.py --load-mixed --profile --compare-load-validation --api-hook api/scripts/test-api-postgres.mjs
```

O runner cria e encerra um cluster descartável e não toca no serviço
PostgreSQL existente. Colunas STORED requerem backfill e espaço/janela de
manutenção em banco populado; alterar a função de máscara exige recomputar
as projeções existentes por migration. A stack Supabase local requer Docker.
