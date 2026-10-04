import test from 'node:test';
import assert from 'node:assert/strict';
import { deploymentChecks } from '../scripts/preflight-deploy.mjs';

const valid={NODE_ENV:'production',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLIC_KEY:'sb_publishable_fixture',SUPABASE_AUTH_ADMIN_KEY:'sb_secret_fixture',WEB_ORIGINS:'https://portal.example.invalid',PASSWORD_RECOVERY_URL:'https://portal.example.invalid/portal/index.html',STRIPE_SECRET_KEY:'rk_live_'+'x'.repeat(32),STRIPE_WEBHOOK_SECRET:'whsec_'+'x'.repeat(32),STRIPE_WEBHOOK_API_VERSION:'2026-09-30.endive',STRIPE_PRICE_MAP:JSON.stringify({essencial:'price_a',profissional:'price_b',rede:'price_c'}),STRIPE_PORTAL_CONFIGURATION_ID:'bpc_fixture',STRIPE_DATABASE_URL:'postgresql://saniflow_billing_worker:senha@database.example.invalid/db',STRIPE_DATABASE_CA_PEM:'fixture-ca',METRICS_TOKEN:'m'.repeat(43)};

test('preflight separa configuração completa de aprovação e nunca inclui valores secretos',()=>{
  const result=deploymentChecks(valid);assert.equal(result.ok,true);
  const serialized=JSON.stringify(result);
  for(const value of [valid.STRIPE_SECRET_KEY,valid.STRIPE_WEBHOOK_SECRET,valid.STRIPE_DATABASE_URL,valid.METRICS_TOKEN,valid.SUPABASE_AUTH_ADMIN_KEY])assert.ok(!serialized.includes(value));
  assert.match(result.scope,/not deployment approval/);
});
test('preflight recusa sandbox, cookies inseguros, catálogo faltante e workers privilegiados',()=>{
  for(const override of [{NODE_ENV:'development'},{COOKIE_SECURE:'false'},{STRIPE_SECRET_KEY:'sk_live_'+'x'.repeat(32)},{STRIPE_SECRET_KEY:'rk_test_'+'x'.repeat(32)},{STRIPE_PRICE_MAP:'{}'},{STRIPE_PRICE_MAP:JSON.stringify({essencial:'price_a',profissional:'price_a',rede:'price_c'})},{STRIPE_DATABASE_URL:'postgresql://postgres:senha@database.example.invalid/db'},{PASSWORD_RECOVERY_URL:'https://other.example.invalid/'},{METRICS_TOKEN:''}])assert.equal(deploymentChecks({...valid,...override}).ok,false);
});
