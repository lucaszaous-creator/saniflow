# Base Supabase do Bopra

Este diretório contém as migrations PostgreSQL para contas, organizações,
unidades, leitura do portal, sincronização versionada e trilha imutável. É uma
fundação de banco; **não significa que a API ou o produto estejam implantados**.
O estado atual e os controles ainda pendentes estão na
[baseline de segurança](../../docs/baseline-seguranca-api.md).

## Estrutura e acesso

- `organizations` é a raiz do tenant. `organization_memberships` vincula contas
  a uma organização e define o papel: `responsavelTecnica`, `nutricionista`,
  `equipeCozinha` ou `cliente`. Os estados são `invited`, `active` e `suspended`.
- `profiles.id` é o UUID de `auth.users.id`. Um trigger cria o perfil ao criar a
  conta. Ele guarda `email`, `display_name` e `professional_registration`; o
  papel não vem do perfil nem de metadata de autenticação.
- `units` pertence a uma organização. `unit_memberships` atribui módulos por
  unidade. Responsáveis técnicas e nutricionistas ativos veem/escrevem nas
  unidades da organização; equipe de cozinha escreve apenas na unidade e nos
  módulos atribuídos; clientes têm acesso somente de leitura aos módulos da
  unidade atribuída. RLS filtra registros e trilha pelo módulo e pelo tenant.
- `synced_records` guarda o estado atual. `record_versions` registra cada
  alteração aceita; exclusões viram tombstones. `audit_events` é append-only e
  encadeia hashes por organização.
- RLS limita as leituras. Clientes não recebem grants de escrita nas tabelas.
  Escritas de sync e trilha passam pelos RPCs autenticados. `service_role`
  também não recebe grants nas tabelas nem EXECUTE dos RPCs desta fundação.
- A leitura de `synced_records`, `record_versions` e `audit_events` é restrita a
  gestores técnicos. `accessible_synced_records` e `portal_snapshot` aplicam escopo
  explícito de organização/unidade/módulo e removem campos financeiros recursivamente
  para os demais perfis, preservando composição nutricional e metadados de versão.
- Toda sessão JWT precisa corresponder a uma entrada ativa em `auth.sessions`.
  Logout ou expiração bloqueia também o acesso direto via RLS e RPC.
- PDFs privados exigem aprovação pela role `saniflow_document_validator`, com
  EXECUTE somente na função de aprovação. Upload sem aprovação fica em quarentena.
  As tabelas privadas de cobrança usam outra role, `saniflow_billing_worker`,
  também sem acesso direto às tabelas.
- Evidências JPEG usam `saniflow-evidencias` e a role
  `saniflow_evidence_validator`, que só reserva e aprova upload. Metadados aprovados
  e suas versões/auditoria são imutáveis. Respostas, NCs e anexos precisam de
  visita acessível na mesma organização/unidade, inclusive nas leituras diretas.
- Para leitura, `etiquetagem` inclui os produtos/lotes de `validades`, e
  `rotulagem` inclui insumos/fichas de `fichas`, sempre na unidade atribuída.
  Essas dependências não concedem escrita nem acesso a custos.

## Contratos dos RPCs

As chamadas usam o JWT individual no cabeçalho `Authorization: Bearer …`.
`auth.uid()` determina a identidade; o banco resolve organização pela unidade,
registro pai e memberships existentes. O gateway deve encaminhar o JWT do
usuário junto com a chave pública do projeto. Não use token `service_role` para
essas chamadas nem coloque segredos de servidor em navegador ou aplicativo.

### `public.apply_sync_batch(p_changes jsonb) -> jsonb`

Recebe o array cru de `POST /v1/sincronizacao/alteracoes`, com até 50 itens. A
chamada PostgREST tem a forma `{"p_changes": [...]}`. Cada objeto aceita somente:

```json
{
  "id": "UUID da alteração",
  "entidade": "PRODUTO ou produto",
  "registroId": "UUID do registro",
  "tipo": "CRIACAO, ATUALIZACAO ou EXCLUSAO",
  "corpo": "{\"unidadeId\":\"UUID\", ...}",
  "criadaEmMillis": 1780000000000,
  "autorId": "UUID da conta autenticada",
  "versaoBase": null
}
```

`corpo` é uma **string** JSON contendo um objeto, como no Android/iOS, limitado
a 256 KiB. IDs de relações aceitam UUID string ou objeto Codable
`{"valor":"UUID"}`. Unidade pode vir em `unidadeId` ou `unitId`; se vier em
ambos, os valores precisam ser iguais. `movimentoDeLote` e `respostaDeVisita`
resolvem a unidade pelo `loteId` ou `visitaId` existente; `naoConformidade`
resolve pelo `visitaId`. Organização nunca é enviada pelo cliente. Em
`ATUALIZACAO`, o objeto é mesclado no nível superior com o snapshot atual, para
suportar payloads parciais como o fechamento de uma não conformidade; arrays e
objetos aninhados são substituídos como valores inteiros. `submitted_body` e o
hash de idempotência preservam o payload original. Enums iOS camelCase e Android
MAIÚSCULAS_COM_SUBLINHADO são normalizados para nomes internos snake_case.

`respostaDeVisita` envia `registroId=itemId` e `corpo` com `visitaId` e
`itemId`. No iOS, `RepositorioAcoes` usa um DTO de sync local para acrescentar
`visitaId`; `RespostaDeVisita` do SaniflowKit continua sem depender da visita.
O banco confere essa relação. IDs UUID são preservados; as chaves legadas do
roteiro padrão (`rdc216-01` a `rdc216-48`) são normalizadas por UUIDv3
determinístico para manter registros offline anteriores à integração. A
resposta é persistida sob um UUIDv5 derivado de `(visitaId,itemId)` com namespace fixo
`87651e23-90ec-5f75-a9e8-2c8fb895aed1`, evitando colisão do item entre visitas.
A primeira `ATUALIZACAO` cria a versão 1; as seguintes criam novas versões.

A resposta mantém o wire contract móvel:

```json
{
  "aceitos": ["UUID da alteração"],
  "recusados": [
    { "id": "UUID da alteração", "motivo": "VERSAO_CONFLITANTE", "versaoNoServidor": 4 }
  ]
}
```

Motivos incluem `DADOS_INVALIDOS`, `AUTORIA_INVALIDA`, `SEM_PERMISSAO`,
`ENTIDADE_GERENCIADA_NO_SERVIDOR`, `VERSAO_BASE_AUSENTE`,
`VERSAO_CONFLITANTE`, `REGISTRO_JA_EXISTE` e `REGISTRO_NAO_ENCONTRADO`.
Reenvio idêntico é idempotente por organização e UUID de alteração. Reuso do
UUID com conteúdo diferente é recusado. Criação aceita base nula ou zero. Se
`versaoBase` em update/delete precisa ser exatamente a versão atual.
Atualização e exclusão sem base são recusadas com `VERSAO_BASE_AUSENTE`;
não há fallback para sobrescrever a alteração de outro dispositivo. As versões
anteriores permanecem em `record_versions`.

`unidade`, `profissional` e `anexo` são gerenciados pelo servidor e recusados
no sync genérico. Anexos entram pelo fluxo de evidências validado na API;
respostas e NCs recusam referências a anexos não aprovados ou de outra visita.

### `public.apply_portal_change(p_change jsonb) -> jsonb`

Recebe um único objeto de alteração do portal. O wire não aceita `autorId`: a
API valida o objeto, injeta o usuário autenticado e o RPC o substitui por
`auth.uid()` novamente. Os campos permitidos são `id`, `entidade`, `registroId`,
`tipo`, `corpo`, `criadaEmMillis` e `versaoBase` opcional. `corpo` é uma string
JSON, como no sync móvel. A API exige cookie de sessão, origem permitida e CSRF
antes de chamar este RPC.

O wrapper chama `apply_sync_batch` com somente essa alteração, reutilizando suas
regras de formato, entidade, versão, organização, unidade e módulo. Uma recusa
retorna os arrays `aceitos` e `recusados` sem evento de auditoria. Uma alteração
aceita acrescenta `audit_events` na mesma transação, com ator e escopo derivados
no servidor. ID/hash do evento são estáveis por organização e UUID da alteração;
replay é idempotente, e falha ao auditar também reverte a gravação do registro.

Sucesso: `200 {"aceitos":["UUID da alteração"],"recusados":[]}`. Conflito de
versão: `409 {"aceitos":[],"recusados":[{"id":"UUID da alteração",
"motivo":"VERSAO_CONFLITANTE","versaoNoServidor":4}]}`. O RPC só é executável
por `authenticated`; usa `search_path` vazio e não concede EXECUTE a `public`,
`anon` ou `service_role`.

### `public.append_audit_events(p_events jsonb) -> jsonb`

Recebe o array cru de `POST /v1/sincronizacao/trilha`, até 100 eventos. Campos:
`id`, `unidadeId`, `entidade`, `registroId`, `acao`, `descricao`, `autorId`,
`autorNome`, `latitude`, `longitude`, `valorAnterior`, `valorNovo`,
`corrigeEvento` e `registradoEmMillis`. `unidadeId` e os valores anterior/novo
podem ser nulos ou ausentes. Evento sem unidade exige exatamente uma organização
ativa para a conta. O array é atômico: qualquer item inválido falha a chamada
toda. A resposta é `{"aceitos":[...],"recusados":[]}`.

O banco verifica `autorId` contra `auth.uid()` e usa nome/registro atuais de
`profiles`; ignora `autorNome` do dispositivo. Preserva horário do cliente como
contexto e cria `received_at`, sequência e hash no servidor. Descrição, valores e
horário do aparelho continuam sendo afirmações do cliente; o hash não prova que
o evento descrito ocorreu. Para alegações forenses fortes, será necessário
ancorar ou exportar hashes fora do banco e vincular eventos a ações validadas
pelo servidor.

### `public.portal_snapshot() -> jsonb`

É `SECURITY DEFINER`, com sessão ativa obrigatória e filtros explícitos de
organização, unidade e módulo. Remove campos financeiros para perfis sem acesso
a custos; insumos recebem `custoOculto: true`. Shape atual:

```json
{
  "geradoEm": "timestamp",
  "registros": {
    "produto": [
      { "id": "UUID", "unidadeId": "UUID", "versao": 2,
        "corpo": { "...": "..." }, "atualizadoEm": "timestamp" }
    ]
  }
}
```

Grupos sem registros não aparecem; tombstones são omitidos. A rota
`GET /v1/portal/snapshot` em `api/src/server.js` projeta essa resposta para o
DTO do portal e não expõe a estrutura interna do banco ao navegador.

### Evidências de visitas

`app_private.reserve_evidence_upload(actor,session,unit,visit,attachment,sha256,size,captured_ms)`
recebe UUIDs, texto SHA-256, tamanho e horário em milissegundos; devolve JSON com
`organizationId`, `unitId`, `visitId`, `id`, `path`, `sha256`, `size`, `approved`,
`tipo` e `capturadoEmMillis`. Só a role dedicada executa a função. O usuário
precisa de sessão ativa e escrita no módulo `visitas` da unidade.

`app_private.approve_evidence_upload(attachment,actor,session,sha256,size,path)`
exige a reserva atual e o objeto naquele caminho. Um caminho rotacionado retorna
erro `40001`; a API deve repetir o fluxo de upload. A aprovação cria a versão
do anexo e auditoria uma única vez. `public.evidence_metadata(p_id uuid)` usa
o JWT do usuário para devolver somente metadados aprovados e autorizados.

Upload sem aprovação fica em quarentena, inclusive para o ator. Após aprovação,
o ator pode baixar antes do vínculo; os demais precisam de resposta/NC da visita
autorizada contendo o ID em `anexos`. Pai excluído, sessão revogada ou retirada
de acesso bloqueiam metadata, snapshot e bytes. Não há UPDATE/DELETE de objetos
para usuários. A cota é 1.000 reservas/objetos e 1 GiB por organização, até
5 MiB por JPEG. Limpeza de quarentena ainda precisa de operação definida.

## Inicialização local

Para a stack completa do Supabase, Docker precisa estar instalado e ativo.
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

Na raiz do repositório:

```powershell
supabase start --workdir infra
supabase db reset --workdir infra
```

`db reset` recria o banco local e aplica `migrations/`. Não há seed de pessoas,
organizações ou registros demonstrativos.

## Implantação

Crie primeiro o projeto Supabase no ambiente e região aprovados, configure Auth,
backup e retenção, e guarde URL/chaves no cofre do servidor. Este repositório
não define ref, URL, senha, chave pública nem segredo de produção.

Depois da revisão da migração e do backup do ambiente alvo, vincule e aplique:

```powershell
supabase link --workdir infra --project-ref <PROJECT_REF>
supabase db push --workdir infra
```

Esses comandos não foram executados. Aplique primeiro em staging e valide o
RPCs, sessões e Storage com contas e memberships representativos.
Não habilite contas reais até passar o gate da baseline de segurança.

## Gestão de membros e limites

A migration `20261003023000_member_administration.sql` acrescenta os RPCs
`organization_members_context`, `prepare_member_creation`, `finalize_member_creation`
e `save_organization_member`, executáveis somente por usuários autenticados.
Eles verificam gestor ativo, organização, vínculos, versões, última administração,
auditoria e cotas dentro de transação com lock por organização. O cadastro reserva
UUID/nonce; o Auth Admin da API precisa escrever a prova em `raw_app_meta_data`
antes de finalizar. `raw_user_meta_data` não autoriza adoção de uma conta.

O catálogo privado `app_private.plan_capacity` define Essencial 1/3,
Profissional 5/15 e Rede 20/50 (unidades/membros). O `price_id` de cada plano é
preenchido pelo deploy a partir do `STRIPE_PRICE_MAP`: `infra/deploy/configurar-pagamento.sh`
(e `instalar.sh`, numa reinstalação com pagamento já configurado) roda
`api/scripts/sincronizar-precos-planos.mjs`, que chama
`app_private.apply_plan_price_map` (migration `20261029002100_plan_capacity_price_map.sql`).
Só a coluna `price_id` muda; limites e preços ficam como estão. Fora do deploy, o
operador do banco roda o mesmo script (IDs fictícios no exemplo):

```sh
MIGRATION_DATABASE_URL=... STRIPE_PRICE_MAP='{"essencial":"price_EXEMPLOEssencial","profissional":"price_EXEMPLOProfissional","rede":"price_EXEMPLORede"}' \
  node api/scripts/sincronizar-precos-planos.mjs
```

O preço canônico de `billing_accounts`, confirmado pelo worker Stripe, precisa
estar mapeado e a assinatura ativa/trial vigente para ampliar a cota.
Preço desconhecido ou assinatura vencida usa Essencial; `checkout_plan` enviado
pelo cliente nunca amplia acesso. Isso não apaga membros existentes acima da cota:
novas ativações/criações aguardam capacidade. Reservas pendentes com conta Auth
provisionada continuam consumindo vaga; repetir a mesma operação recupera o cadastro.
Não há janitor que exclua usuários Auth automaticamente. Reserva vencida sem usuário
pode ser renovada após nova verificação de capacidade.

Conta em várias organizações conserva nome global e sessões de outra organização
ativa ao ser suspensa em uma delas. O acesso suspenso continua recusado no escopo
da organização. Seleção explícita de organização pelo cliente ainda é pendente.
Os testes PG locais usam um cluster descartável, Auth SQL mínimo e mocks separados
do SDK Auth Admin; não criam usuários em um projeto externo.

## Integração e decisões pendentes

- Organização inicial e convites por e-mail não são provisionados por esta API.
  Unidades, membros, suspensão e papéis/módulos usam os RPCs administrativos
  autenticados. Não há autoinscrição em uma organização.
- `/v1/acesso/entrar` continua como adaptador da API: autentica no Supabase Auth
  e retorna access token do usuário com `profiles.id` como `profissionalId`. O
  DTO atual não seleciona organização/unidade; a API precisa resolver contas
  com mais de um membership antes do sync.
- Android/iOS atualizados preservam a versão recebida no snapshot e a enviam
  em updates. Filas antigas sem base serão recusadas e precisam de resolução
  explícita de conflito; não devem ser reenviadas com versão inventada.
- O iOS importa snapshots, renova a credencial e envia a trilha na sincronização.
  O agendamento de fundo depende do sistema e requer homologação em aparelho.
- Clientes iOS atualizados incluem `visitaId` no payload de sync da resposta,
  sem alterar o modelo de domínio. Versões antigas que omitam o campo serão
  recusadas com `IDENTIFICADOR_RESPOSTA_INVALIDO` até serem atualizadas.
- Evidências de visitas (`anexo`) usam agora a migration
  `20261003011000_evidence_access.sql`, com bucket privado, worker de validação,
  cotas e leitura vinculada à visita. A migração `20260928000000_document_storage.sql`
  e a aprovação de documentos tratam PDFs do acervo. Os fluxos precisam de
  homologação real de Storage e dos clientes. Veja
  `docs/arquivos-de-documentos.md` para o contrato e as limitações.
- O hash chain detecta alterações/inconsistências, mas o dono/superuser do banco
  pode desativar triggers ou reescrever a cadeia. Use exportação assinada ou
  âncora externa antes de apresentar a trilha como prova inviolável.
- A stack Supabase localhost passou em 70 cenários no checkpoint
  `8d39d8a`. A carga PG15 passou no medidor atual, com a ressalva do
  comparativo legado acima. A liberação depende dos gates externos do relatório.
