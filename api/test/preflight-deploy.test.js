import test from 'node:test';
import assert from 'node:assert/strict';
import { deploymentChecks } from '../scripts/preflight-deploy.mjs';

const valid={NODE_ENV:'production',DATABASE_URL:'postgresql://bopra_api:fixture@database.example.invalid/db',AUTH_DATABASE_URL:'postgresql://bopra_auth:fixture@database.example.invalid/db',DOCUMENT_DATABASE_URL:'postgresql://saniflow_document_validator:fixture@database.example.invalid/db',EVIDENCE_DATABASE_URL:'postgresql://saniflow_evidence_validator:fixture@database.example.invalid/db',SMTP_HOST:'smtp.example.invalid',SMTP_FROM:'Bopra <test@example.invalid>',MAIL_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64'),WEB_ORIGINS:'https://portal.example.invalid',PASSWORD_RECOVERY_URL:'https://portal.example.invalid/portal/index.html',STRIPE_SECRET_KEY:'rk_live_'+'x'.repeat(32),STRIPE_WEBHOOK_SECRET:'whsec_'+'x'.repeat(32),STRIPE_WEBHOOK_API_VERSION:'2026-09-30.endive',STRIPE_PRICE_MAP:JSON.stringify({essencial:'price_a',profissional:'price_b',rede:'price_c'}),STRIPE_PORTAL_CONFIGURATION_ID:'bpc_fixture',STRIPE_DATABASE_URL:'postgresql://saniflow_billing_worker:senha@database.example.invalid/db',STRIPE_DATABASE_CA_PEM:'fixture-ca',METRICS_TOKEN:'m'.repeat(43)};

test('preflight separa configuração completa de aprovação e nunca inclui valores secretos',()=>{
  const result=deploymentChecks(valid);assert.equal(result.ok,true);
  const serialized=JSON.stringify(result);
  for(const value of [valid.STRIPE_SECRET_KEY,valid.STRIPE_WEBHOOK_SECRET,valid.STRIPE_DATABASE_URL,valid.METRICS_TOKEN,valid.AUTH_DATABASE_URL])assert.ok(!serialized.includes(value));
  assert.match(result.scope,/not deployment approval/);
});
test('preflight recusa sandbox, cookies inseguros, catálogo faltante e workers privilegiados',()=>{
  for(const override of [{NODE_ENV:'development'},{COOKIE_SECURE:'false'},{STRIPE_SECRET_KEY:'sk_live_'+'x'.repeat(32)},{STRIPE_SECRET_KEY:'rk_test_'+'x'.repeat(32)},{STRIPE_PRICE_MAP:'{}'},{STRIPE_PRICE_MAP:JSON.stringify({essencial:'price_a',profissional:'price_a',rede:'price_c'})},{STRIPE_DATABASE_URL:'postgresql://postgres:senha@database.example.invalid/db'},{PASSWORD_RECOVERY_URL:'https://other.example.invalid/'},{METRICS_TOKEN:''}])assert.equal(deploymentChecks({...valid,...override}).ok,false);
});
