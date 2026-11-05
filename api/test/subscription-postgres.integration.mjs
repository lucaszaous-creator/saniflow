// Real SQL locks/RLS/immutable history in a disposable loopback-only database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

export async function runSubscriptionPostgresChecks({ databaseUrl }) {
  let database;try { database = new URL(databaseUrl); } catch { throw new Error('Use o runner PostgreSQL descartável local.'); }
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname)
    || database.username !== 'saniflow_test' || database.search || database.hash) throw new Error('Use o runner PostgreSQL descartável local.');
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 5, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  const cases = [], sessions = new Map();
  const check = (teste, condition) => { cases.push({ teste, passou: Boolean(condition) });assert.ok(condition, teste); };
  const actor = async (id, sql, values = []) => {
    const client = await pool.connect();
    try {
      await client.query('begin;set local role authenticated');
      await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [id, JSON.stringify({ sub: id, session_id: sessions.get(id) })]);
      const response = await client.query(sql, values);await client.query('commit');return response.rows[0]?.value;
    } catch (error) { await client.query('rollback');throw error; } finally { client.release(); }
  };
  const codeIs = async (id, sql, values, code) => { try { await actor(id, sql, values);return false; } catch (error) { return error.code === code; } };
  async function seedOrg(status) {
    const org = randomUUID(), admin = randomUUID(), cook = randomUUID(), unit = randomUUID();
    for (const id of [admin, cook]) {
      const session = randomUUID();sessions.set(id, session);
      await pool.query('insert into auth.users(id,email)values($1,$2)', [id, id + '@example.invalid']);
      await pool.query("insert into auth.sessions(id,user_id,not_after)values($1,$2,now()+interval '1 day')", [session, id]);
    }
    await pool.query("insert into public.organizations(id,name,slug)values($1,'Assinatura PG fictícia',$2)", [org, 'subscription-' + org]);
    await pool.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$2,'responsavelTecnica'),($1,$3,'equipeCozinha')", [org, admin, cook]);
    await pool.query("insert into public.units(id,organization_id,name,segment,time_zone)values($1,$2,'Cozinha de assinatura','restaurante','UTC')", [unit, org]);
    await pool.query("insert into public.unit_memberships(organization_id,unit_id,user_id,modules)values($1,$2,$3,array['validades','documentos','visitas'])", [org, unit, cook]);
    if (status) await pool.query("insert into app_private.billing_accounts(organization_id,status,period_end)values($1,$2,extract(epoch from now()+interval '14 days')::bigint)", [org, status]);
    return { org, admin, cook, unit };
  }
  const access = (a, id = a.admin) => actor(id, 'select public.subscription_access($1)as value', [a.org]);
  const change = (a, name = 'Produto PG') => ({ id: randomUUID(), entidade: 'PRODUTO', registroId: randomUUID(), tipo: 'CRIACAO',
    corpo: JSON.stringify({ unidadeId: a.unit, nome: name, ativo: true, regras: {} }), criadaEmMillis: Date.now(), versaoBase: 0, autorId: a.admin });
  const sync = (a, changes) => actor(a.admin, 'select public.apply_sync_batch($1::jsonb)as value', [JSON.stringify(changes)]);
  const prepare = (a) => actor(a.admin, 'select public.prepare_member_creation($1,$2::jsonb)as value', [randomUUID(), JSON.stringify({
    nome: 'Novo membro', email: randomUUID() + '@example.invalid', perfil: 'equipeCozinha', unidades: [{ unidadeId: a.unit, modulos: ['validades'] }], passwordProof: 'a'.repeat(128)
  })]);
  try {
    const a = await seedOrg('trialing'), b = await seedOrg(null), saved = change(a), queued = change(a, 'Offline preservado');
    const publicAccess = await access(a, a.cook);
    check('Assinatura/PG membro cozinha lê acesso comercial sem IDs financeiros', publicAccess.permiteOperacoes && !Object.hasOwn(publicAccess, 'customerId') && !Object.hasOwn(publicAccess, 'priceId'));
    check('Assinatura/PG tenant externo não consulta entitlement', await codeIs(b.admin, 'select public.subscription_access($1)as value', [a.org], '42501'));
    check('Assinatura/PG ausência não inicia trial automaticamente', (await access(b)).status === 'none' && !(await access(b)).permiteOperacoes);
    const firstResult=await sync(a,[saved]);
    check('Assinatura/PG trial vigente grava registro validado: '+JSON.stringify(firstResult), firstResult.aceitos.includes(saved.id));
    const rangeArgs = [a.unit, randomUUID(), new Date().toISOString().slice(0, 10), randomUUID()];
    const range = await actor(a.admin, 'select public.reserve_lot_range($1,$2,$3,$4)as value', rangeArgs);
    // Tolerância de 7 dias (20261105100000): o gatilho guarda quando o past_due
    // apareceu; durante ela a escrita segue e o plano pago continua valendo.
    const paidPlan = (await pool.query("select plan,price_id from app_private.plan_capacity where plan<>'essencial' and price_id is not null order by units desc limit 1")).rows[0]
      ?? (await pool.query("update app_private.plan_capacity set price_id='price_SubscriptionGraceRede' where plan='rede' returning plan,price_id")).rows[0];
    await pool.query("update app_private.billing_accounts set status='past_due',subscription_id=$2,price_id=$3,period_end=extract(epoch from now()+interval '30 days')::bigint where organization_id=$1",
      [a.org, 'sub_Grace' + a.org.replaceAll('-', '').slice(0, 12), paidPlan.price_id]);
    const since = Number((await pool.query('select past_due_since from app_private.billing_accounts where organization_id=$1', [a.org])).rows[0].past_due_since);
    const grace = await access(a);
    check('Assinatura/PG past_due abre 7 dias de tolerância a partir da recusa, não do período adiantado',
      grace.permiteOperacoes && grace.tolerancia && grace.toleranciaAte === since + 604800 && grace.politica === '2026-11-05' && Math.abs(since - Date.now() / 1000) < 60);
    const graceChange = change(a, 'Gravado na tolerância');
    check('Assinatura/PG gravação aceita durante a tolerância', (await sync(a, [graceChange])).aceitos.includes(graceChange.id));
    check('Assinatura/PG billing_entitled concorda com a tolerância', await actor(a.admin, 'select public.billing_entitled($1)as value', [a.org]));
    check('Assinatura/PG tolerância mantém os limites do plano pago',
      (await pool.query('select app_private.organization_capacity($1)as value', [a.org])).rows[0].value.plano === paidPlan.plan);
    await pool.query("update app_private.billing_accounts set past_due_since=floor(extract(epoch from now()-interval '7 days'))::bigint where organization_id=$1", [a.org]);
    check('Assinatura/PG fim da tolerância volta ao limite do Essencial',
      (await pool.query('select app_private.organization_capacity($1)as value', [a.org])).rows[0].value.plano === 'essencial');
    const denied = await sync(a, [saved, queued]);
    check('Assinatura/PG inadimplência reconhece aceito e mantém item offline recusado', denied.aceitos.includes(saved.id) && denied.recusados.some(row => row.id === queued.id && row.motivo === 'ASSINATURA_NECESSARIA'));
    const unchanged = await pool.query('select count(*)::integer as count from public.record_versions where organization_id=$1', [a.org]);
    check('Assinatura/PG recusa/reentrega não geram versão extra nem gravação silenciosa', unchanged.rows[0].count === 2);
    const history = await actor(a.admin, 'select public.portal_snapshot_json()as value');
    check('Assinatura/PG histórico continua legível após inadimplência', history.registros.produto.some(row => row.id === saved.registroId));
    check('Assinatura/PG faixa aceita continua idempotente após inadimplência', (await actor(a.admin, 'select public.reserve_lot_range($1,$2,$3,$4)as value', rangeArgs)).reservaId === range.reservaId);
    check('Assinatura/PG nova faixa é negada com P4020', await codeIs(a.admin, 'select public.reserve_lot_range($1,$2,$3,$4)as value', [...rangeArgs.slice(0, 3), randomUUID()], 'P4020'));
    try { await prepare(a);check('Assinatura/PG nova aquisição de membro negada', false); } catch (error) { check('Assinatura/PG nova aquisição de membro negada', error.code === 'P4020'); }
    const inactive = await actor(a.admin, 'select public.save_organization_member($1,$2,1,$3::jsonb)as value', [a.cook, randomUUID(), JSON.stringify({ nome: a.cook + '@example.invalid', perfil: 'equipeCozinha', ativo: false, unidades: [{ unidadeId: a.unit, modulos: ['validades'] }] })]);
    check('Assinatura/PG revogação preserva segurança mesmo sem entitlement', inactive.membro.ativo === false);
    check('Assinatura/PG último administrador não pode ser removido por inadimplência', await codeIs(a.admin, 'select public.save_organization_member($1,$2,1,$3::jsonb)as value', [a.admin, randomUUID(), JSON.stringify({ nome: 'Administrador', perfil: 'responsavelTecnica', ativo: false, unidades: [] })], '22023'));
    await pool.query("update app_private.billing_accounts set status='active',cancel_at_period_end=true,period_end=extract(epoch from now()+interval '1 day')::bigint where organization_id=$1", [a.org]);
    check('Assinatura/PG cancelamento futuro mantém operações até período contratado', (await access(a)).permiteOperacoes && (await access(a)).cancelAtPeriodEnd);
    check('Assinatura/PG reativação posterior sincroniza exatamente a pendência antes recusada', (await sync(a, [queued])).aceitos.includes(queued.id));
    check('Assinatura/PG sair do past_due apaga o início da tolerância',
      (await pool.query('select past_due_since from app_private.billing_accounts where organization_id=$1', [a.org])).rows[0].past_due_since === null);
    await pool.query('update app_private.billing_accounts set period_end=floor(extract(epoch from now()))::bigint where organization_id=$1', [a.org]);
    check('Assinatura/PG limite UTC exclusivo não permite escrita no segundo final', !(await access(a)).permiteOperacoes);
    check('Assinatura/PG cancelamento agendado que chegou ao fim não ganha tolerância', (await access(a)).tolerancia === false);
    await pool.query("update app_private.billing_accounts set cancel_at_period_end=false,period_end=extract(epoch from now()-interval '6 days')::bigint where organization_id=$1", [a.org]);
    const renewal = await access(a);
    check('Assinatura/PG período pago vencido sem renovação tem tolerância até 7 dias após o fim',
      renewal.permiteOperacoes && renewal.tolerancia && renewal.toleranciaAte === renewal.periodEnd + 604800);
    await pool.query("update app_private.billing_accounts set period_end=floor(extract(epoch from now()-interval '7 days'))::bigint where organization_id=$1", [a.org]);
    check('Assinatura/PG tolerância termina no 7º dia (fim exclusivo)', !(await access(a)).permiteOperacoes);
    try { await prepare(a);check('Assinatura/PG fim da tolerância nega aquisição de membro', false); } catch (error) { check('Assinatura/PG fim da tolerância nega aquisição de membro', error.code === 'P4020'); }
    await pool.query("update app_private.billing_accounts set status='trialing',subscription_id=null,period_end=extract(epoch from now()-interval '1 hour')::bigint where organization_id=$1", [a.org]);
    check('Assinatura/PG avaliação gratuita sem cartão termina sem tolerância', !(await access(a)).permiteOperacoes && (await access(a)).tolerancia === false);
    await pool.query("update app_private.billing_accounts set status='canceled',period_end=extract(epoch from now()+interval '1 day')::bigint where organization_id=$1", [a.org]);
    check('Assinatura/PG cancelamento efetivo bloqueia apesar de período futuro', !(await access(a)).permiteOperacoes);
    const hidden = await pool.query("select not has_function_privilege('authenticated','app_private.apply_sync_batch_before_subscription(jsonb)','EXECUTE') and not has_function_privilege('authenticated','app_private.assert_operational_subscription(uuid)','EXECUTE') as value");
    check('Assinatura/PG cores e guard não podem ser chamados diretamente por cliente', hidden.rows[0].value);
    check('Assinatura/PG tenant B sem plano permanece sem efeitos de tenant A', !(await access(b)).permiteOperacoes);
    return cases;
  } finally { await pool.end(); }
}
