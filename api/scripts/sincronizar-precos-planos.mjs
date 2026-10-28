// Preenche app_private.plan_capacity.price_id a partir do STRIPE_PRICE_MAP do
// deploy (O1 do Teste 3). Só a coluna price_id muda; unidades, membros e preços
// ficam como estão. Rodar de novo com o mesmo mapa não altera nada.
//   MIGRATION_DATABASE_URL=... STRIPE_PRICE_MAP='{"essencial":"price_..."}' node scripts/sincronizar-precos-planos.mjs
// Chamado por infra/deploy/instalar.sh e infra/deploy/configurar-pagamento.sh.
import pg from 'pg';
import { pathToFileURL } from 'node:url';

export function lerMapaDePrecos(texto) {
  let mapa;
  try { mapa = JSON.parse(texto || ''); } catch { throw new Error('STRIPE_PRICE_MAP precisa ser JSON.'); }
  // As mesmas regras de api/src/stripe-billing.js.
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa) || !Object.keys(mapa).length || Object.keys(mapa).length > 30 ||
    Object.entries(mapa).some(([plano, id]) => !/^[a-z0-9][a-z0-9_-]{0,49}$/.test(plano) || typeof id !== 'string' || !/^price_[A-Za-z0-9]+$/.test(id)))
    throw new Error('STRIPE_PRICE_MAP inválido.');
  return mapa;
}

export async function sincronizarPrecosPlanos(connectionString, texto, { ssl } = {}) {
  if (!connectionString) throw new Error('MIGRATION_DATABASE_URL obrigatório (somente operações).');
  const mapa = lerMapaDePrecos(texto);
  const c = new pg.Client({ connectionString, ssl: ssl ?? (process.env.DATABASE_TLS === 'false' ? false : { rejectUnauthorized: true }) });
  await c.connect();
  try {
    await c.query('begin');
    const { rows } = await c.query('select plano,price_id_antes,price_id_depois from app_private.apply_plan_price_map($1::jsonb)', [JSON.stringify(mapa)]);
    await c.query('commit');
    return rows;
  } catch (error) {
    await c.query('rollback').catch(() => {});
    throw error;
  } finally { await c.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const linhas = await sincronizarPrecosPlanos(process.env.MIGRATION_DATABASE_URL, process.env.STRIPE_PRICE_MAP);
    for (const l of linhas) console.log(`${l.plano}: ${l.price_id_antes ?? '(vazio)'} -> ${l.price_id_depois ?? '(vazio)'}`);
    console.log('Planos ligados aos preços da Stripe.');
  } catch (error) {
    console.error('ERRO: não foi possível ligar os planos aos preços: ' + error.message);
    process.exit(1);
  }
}
