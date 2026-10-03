# API Saniflow

Serviço Node/Fastify que liga os clientes ao Supabase. O navegador e os aplicativos usam a chave pública junto com a sessão do usuário; nenhuma chave `service_role` é aceita ou necessária.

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

`versaoBase` pode ser omitida, nula ou zero para criação. A API exige cookie de sessão,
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
No snapshot móvel, `precoCentavos` e `precoPorQuantidade` são enviados como nulos
com `custoOculto: true` para perfis sem permissão de custo; o cliente pode
consultar composição e alergênicos sem receber os valores de compra.

## Desenvolvimento

1. Copie `.env.example` para `.env` e configure o URL do projeto Supabase e uma chave pública (publishable/anon). Não use `service_role`.
2. Aplique as migrações com o Supabase CLI usando `--workdir ../infra/supabase`.
3. Execute `npm install` e `npm start`.

O portal web chama `https://api.saniflow.com.br`; em desenvolvimento, altere temporariamente `API_BASE` em `site/portal/portal-api.js` para o host local.

## Segurança e implantação

- Os caminhos `/v1/web/*` aceitam apenas origens listadas em `WEB_ORIGINS`; cookies são host-only e o navegador nunca recebe tokens.
- Escritas via cookie exigem token CSRF de dupla submissão e origem permitida. CORS é restrito às origens do painel.
- A edição de portal usa `apply_portal_change`, que delega validação de entidade, versão e módulos ao `apply_sync_batch`; gravação e evento auditável pertencem à mesma transação PostgreSQL.
- As rotas móveis validam o bearer token no Auth e executam RPCs como o usuário autenticado. O banco deriva ator e organização das memberships; os campos de identidade enviados pelo cliente não concedem acesso.
- Lotes têm tamanho limitado, validação e limites de requisição. A instância precisa ficar atrás do TLS e da borda de rate limiting/WAF da hospedagem.
- Recuperação de senha, arquivos PDF do acervo, unidades e acessos por unidade têm rotas implementadas. Precisam de homologação com Supabase; convites e criação inicial de organização/conta continuam fora desse fluxo.
- Não há projeto Supabase, credenciais de produção nem DNS configurados neste repositório; portanto, não existe ainda endpoint disponível para contas reais.

## Verificação de produção — 03/10/2026

Execute `npm ci --ignore-scripts`, `npm run check` e `npm test`. Os testes usam
Auth simulado e cobrem contratos HTTP, cookies, CSRF, configuração e limites;
não substituem testes de RLS, Storage ou autenticação real. O CI também executa
`npm audit --omit=dev --audit-level=high`.

A API exige URL HTTPS em produção e chave `sb_publishable_*` ou JWT de papel
`anon`; chaves administrativas são recusadas. Respostas têm `Cache-Control:
no-store`. `TRUSTED_PROXIES`, quando necessário, deve conter somente os IPs/CIDRs
dos proxies controlados; primeiro restrinja a entrada de rede ao proxy. Nunca
confie em um cabeçalho encaminhado por qualquer origem. O limitador atual guarda
contadores por processo; múltiplas réplicas precisam de proteção compartilhada.

`/health` verifica somente que o processo responde. O limite de 30 segundos
configurado no servidor é para recebimento da requisição; não é um prazo total
das consultas externas. SIGTERM/SIGINT encerram o Fastify com prazo de 15 segundos.
Monitoramento de dependências, testes de carga e recuperação ainda são necessários.

Consulte a [auditoria de produção](../docs/auditoria-producao-2026-10-03/relatorio.html)
para os bloqueios e os critérios de aceite, incluindo a exposição de custos
reproduzida no PostgreSQL local. As alterações locais não liberam produção.

### Portal em localhost

Execute `npm run local:simulado` nesta pasta. Abre o portal em
`http://localhost:4173/portal/` e a API em `http://localhost:8080/health`.
A conta fictícia é `teste@example.invalid`, senha de teste `LocalTeste123!`.
O script usa a API real com respostas Auth/REST simuladas e não envia chamadas
ao Supabase. Permite conferir login, sessão, navegação e logout; não valida
gravações persistentes, entrega de e-mail ou arquivos reais. Pare com Ctrl+C.

Para testar SQL real separadamente, na raiz do projeto execute
`python ferramentas/testar-postgres-local.py`. O resultado atual é vermelho
pelos três caminhos de leitura indevida de custos, preservados como regressão.
