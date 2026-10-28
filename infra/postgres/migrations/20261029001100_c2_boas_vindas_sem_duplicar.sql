-- C2 (rodada de testes de 28/10/2026, Teste 5): duas criações simultâneas do
-- mesmo membro, com o mesmo operacaoId, recebem o mesmo resultado de
-- finalize_member_creation e as duas enfileiravam o e-mail de boas-vindas.
--
-- A fila ganha uma chave de deduplicação opcional. A API grava
-- `boas_vindas:<operacaoId>` (o UUID da operação, nunca e-mail, nome ou outro
-- dado pessoal) com `on conflict (dedupe_key) do nothing`; os demais e-mails
-- (recuperação, alertas, resumo) continuam com a chave nula, e nulos não
-- conflitam entre si. Coluna nova e nula: nenhuma linha existente impede o
-- índice único.
--
-- Fica em infra/postgres/migrations porque auth.mail_outbox é criada em
-- infra/postgres/platform.sql, que roda depois de infra/supabase/migrations.
alter table auth.mail_outbox add column dedupe_key text;
alter table auth.mail_outbox add constraint mail_outbox_dedupe_key_unique unique (dedupe_key);
alter table auth.mail_outbox add constraint mail_outbox_dedupe_key_formato
  check (dedupe_key is null or dedupe_key ~ '^[a-z_]{1,40}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
