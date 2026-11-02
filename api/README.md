# API Bopra — PostgreSQL próprio

Produção usa Node.js 22, Fastify e PostgreSQL 16. Não requer Supabase, GoTrue,
PostgREST nem serviço externo de arquivos. O SDK Supabase é dependência de
desenvolvimento apenas para preservar fixtures históricas de regressão.

## Preparar banco novo

1. Instalar dependências: `npm ci --ignore-scripts`.
2. Configurar `MIGRATION_DATABASE_URL` com credencial de manutenção, fora do
   checkout. Usar TLS verificado; `DATABASE_TLS=false` somente em loopback/rede
   privada Compose.
3. Executar `npm run db:migrate`. Migrações têm lock exclusivo, transação e
   checksum; segunda execução não reaplica. Não editar migrações já aplicadas.
4. Gerar senhas distintas de pelo menos 32 caracteres nas variáveis indicadas em
   `infra/postgres/operations.env.example`. Executar
   `node scripts/configure-database-roles.mjs`.
5. Preparar variáveis da API com `.env.example`. A API recebe somente as
   conexões das roles dedicadas, nunca a credencial de manutenção.
6. Criar a primeira empresa com `npm run account:create`, fornecendo por stdin
   JSON com `email,nome,empresa,slug` (e `pais`, `idioma` opcionais), com
   `AUTH_DATABASE_URL` e `PASSWORD_RECOVERY_URL` no ambiente. Não há senha: o
   script cria a organização e um convite de uso único (7 dias) para a primeira
   responsável técnica, imprime o link e, com SMTP configurado, põe o convite na
   fila de e-mail. Rodar de novo com o mesmo `organizacaoId` troca o link. Os
   membros seguintes entram por convite pelo portal (Equipe e membros).
7. Iniciar com `npm start`.

As migrações históricas continuam em `infra/supabase/migrations` para preservar
identidade e revisão. São SQL PostgreSQL aplicado pelo novo runner; esse nome
não instala nem exige Supabase. `infra/postgres/bootstrap.sql` fornece os
schemas de contas/arquivos e roles aos quais as políticas existentes se referem.

## Acesso e arquivos

- Senhas scrypt com sal individual. Access tokens opacos de 15 minutos e refresh
  até 30 dias; somente hashes no banco. Revogação consultada a cada operação.
- Renovações paralelas compartilham resposta por até 5 segundos em memória de
  uma instância; fora dessa janela, replay revoga a família da sessão.
- Recuperação por SMTP com TLS, fila cifrada AES-GCM e token de uso único.
  Trocar senha revoga todas as sessões do titular. Sessão de recuperação não
  acessa dados operacionais.
- PDFs/JPEGs privados ficam em `storage.object_data` no mesmo PostgreSQL.
  Validação, quarentena, cotas e autorização por empresa/unidade continuam.
  Download temporário expira em 60 segundos e revalida permissões/sessão.
- `/health` indica processo vivo. `/ready` confere schema, roles reais, fila
  de e-mail e, quando configurada, a conexão dedicada de cobrança.
- Usar uma instância da API. Múltiplas réplicas exigem coordenação compartilhada
  para limitação de tentativas e renovação de sessão.

## Avaliação e cobrança

Provisionamento assistido cria uma avaliação de 14 dias, uma única vez por
organização. Checkout preserva o fim original e não inventa pagamento.
A Stripe exige trial_end pelo menos 48 horas no futuro: na janela final de
49 horas, novas contratações ficam disponíveis ao terminar a avaliação.
Antes dessa janela, Checkout mantém o prazo original; após expirar, não concede
novo trial. Dados/leitura e recuperação continuam disponíveis após expiração;
escrita exige direito comercial vigente.

Stripe live, preços BRL e Customer Portal precisam de configuração real.
`node scripts/preflight-deploy.mjs --env /caminho/externo/api.env` verifica
configuração sem imprimir valores. Não comprova entrega SMTP, pagamentos ou DNS.

## Verificar

- `npm test`: contratos web/mobile e regressões de segurança.
- `npm run test:native`: somente com banco descartável e
  `MIGRATION_DATABASE_URL`; aplica todo o esquema e verifica auth/RLS/arquivos.
- `node --test test/backup-native.integration.mjs`: depois do teste nativo,
  PostgreSQL local descartável e ferramentas PostgreSQL 16. Testa backup cifrado
  e restauração integral, comparando tabelas, permissões e bytes.
- `npm run local:simulado`: fixture histórica local, não modo de produção.

Instalação/backup: [infra/deploy/README.md](../infra/deploy/README.md).
