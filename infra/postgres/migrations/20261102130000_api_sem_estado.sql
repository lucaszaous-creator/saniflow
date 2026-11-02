-- API sem estado, pronta para duas instâncias, sem Redis (relatório de
-- desempenho de 02/11, tarefa 5).
--
-- 1. Renovação de token com janela de tolerância. Duas renovações simultâneas
--    do mesmo refresh token, chegando a instâncias diferentes, recebem o mesmo
--    par. O par sucessor não fica gravado: ele é derivado do token antigo
--    (HMAC com o próprio token como chave) e de rotation_nonce. Só quem tem o
--    token antigo recalcula o par, e o banco guarda, como antes, só hashes. O
--    reuso fora da janela (rotated_at + 10 s), ou depois de o sucessor já ter
--    sido renovado, continua derrubando a sessão inteira.
-- 2. Limitadores por conta (login, recuperação, troca de senha, PIN) numa
--    tabela UNLOGGED: atualização atômica por upsert, limpeza das janelas
--    vencidas e nenhum dado pessoal (a chave é HMAC do e-mail com segredo do
--    banco). UNLOGGED não vai para o WAL: depois de uma queda do PostgreSQL a
--    tabela volta vazia, e o efeito é só zerar as contagens.
begin;
alter table auth.used_refresh
  add column rotation_nonce text check(rotation_nonce is null or rotation_nonce ~ '^[A-Za-z0-9_-]{43}$'),
  add column rotated_at timestamptz;
comment on column auth.used_refresh.rotation_nonce is
'Sal da derivação do par sucessor (HMAC com o refresh token antigo como chave). Sozinho não reconstrói token nenhum.';
comment on column auth.used_refresh.rotated_at is
'Instante da renovação; até 10 s depois, o mesmo token antigo recebe o mesmo par (janela de tolerância).';

create unlogged table auth.rate_limits(
  scope text not null check(scope ~ '^[a-z][a-z0-9_]{0,39}$'),
  key text not null check(key ~ '^[0-9a-f]{64}$'),
  count integer not null default 0 check(count>=0),
  pending integer not null default 0 check(pending>=0),
  blocked_until timestamptz,
  pending_until timestamptz,
  expires_at timestamptz not null,
  primary key(scope,key)
);
create index rate_limits_expires_idx on auth.rate_limits(expires_at);
comment on table auth.rate_limits is
'Janelas dos limitadores por conta (api/src/account-limit.js), compartilhadas entre instâncias da API. UNLOGGED: some numa queda, por desenho.';
-- O segredo da chave fica no banco, criado uma vez; instâncias diferentes
-- chegam à mesma chave sem variável de ambiente nova.
create table auth.rate_limit_secret(id boolean primary key default true check(id),secret bytea not null);
insert into auth.rate_limit_secret(secret) values(extensions.gen_random_bytes(32));
alter table auth.rate_limits enable row level security;
alter table auth.rate_limit_secret enable row level security;
grant select,insert,update,delete on auth.rate_limits to bopra_auth;
grant select on auth.rate_limit_secret to bopra_auth;
create policy bopra_auth_select on auth.rate_limits as permissive for select to bopra_auth using(true);
create policy bopra_auth_insert on auth.rate_limits as permissive for insert to bopra_auth with check(true);
create policy bopra_auth_update on auth.rate_limits as permissive for update to bopra_auth using(true) with check(true);
create policy bopra_auth_delete on auth.rate_limits as permissive for delete to bopra_auth using(true);
create policy bopra_auth_select on auth.rate_limit_secret as permissive for select to bopra_auth using(true);
commit;
