// Alertas por e-mail gerados pela API: temperatura fora da faixa (a cada
// minuto), resumo diário de validades (uma vez por dia, a partir das 7h de
// Brasília) e resumo semanal (às segundas, no mesmo horário, com a semana
// anterior). O banco escolhe e marca o que é novo; aqui só se monta a
// mensagem e se põe na fila de e-mail, na mesma transação da marcação.
import { transaction } from '../postgres/database.js';

const FUSO = 'America/Sao_Paulo';
export const diaLocal = (agora = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
// Segunda-feira da semana anterior a `dia` (AAAA-MM-DD, uma segunda).
export const semanaAnterior = (dia) => new Date(Date.parse(dia + 'T12:00:00Z') - 7 * 86_400_000).toISOString().slice(0, 10);
const horaLocal = (agora = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', hour12: false }).format(agora));

export function iniciarAlertas({ pool, mailer, portalUrl, logger, intervaloMs = 60_000, horaDoResumo = 7, relogio = () => new Date() }) {
  if (!pool || !mailer) return null;
  const base = String(portalUrl || '').replace(/#.*$/, '');
  let rodando = null; let parado = false;

  async function temperaturas() {
    return transaction(pool, async (c) => {
      const { rows } = await c.query('select * from app_private.claim_temperature_alerts(50)');
      let enviados = 0;
      for (const r of rows) for (const email of r.destinatarios || []) {
        await mailer.enqueueWith(c, { tipo: 'alerta_temperatura', email, unidade: r.unidade, equipamento: r.equipamento,
          leitura: Number(r.leitura), minimo: r.minimo === null ? null : Number(r.minimo), maximo: r.maximo === null ? null : Number(r.maximo),
          em: new Date(r.em).toISOString(), autor: r.autor, url: base + '#temperatures', preferencias: base + '#settings' });
        enviados += 1;
      }
      return enviados;
    });
  }

  async function validades() {
    const agora = relogio();
    if (horaLocal(agora) < horaDoResumo) return 0;
    const dia = diaLocal(agora);
    return transaction(pool, async (c) => {
      const { rows } = await c.query('select * from app_private.claim_daily_expiry_digest($1::date)', [dia]);
      let enviados = 0;
      for (const r of rows) for (const email of r.destinatarios || []) {
        await mailer.enqueueWith(c, { tipo: 'resumo_validades', email, dia, lotes: r.lotes, url: base + '#lots', preferencias: base + '#settings' });
        enviados += 1;
      }
      return enviados;
    });
  }

  async function semanal() {
    const agora = relogio();
    if (horaLocal(agora) < horaDoResumo) return 0;
    const dia = diaLocal(agora);
    if (new Date(dia + 'T12:00:00Z').getUTCDay() !== 1) return 0;
    const semana = semanaAnterior(dia);
    return transaction(pool, async (c) => {
      const { rows } = await c.query('select * from app_private.claim_weekly_digest($1::date)', [semana]);
      let enviados = 0;
      for (const r of rows) for (const email of r.destinatarios || []) {
        await mailer.enqueueWith(c, { tipo: 'resumo_semanal', email, organizacao: r.organizacao, resumo: r.resumo,
          url: base + '#dashboard', preferencias: base + '#settings' });
        enviados += 1;
      }
      return enviados;
    });
  }

  async function ciclo() {
    if (parado || rodando) return rodando;
    rodando = (async () => {
      try {
        const total = (await temperaturas()) + (await validades()) + (await semanal());
        if (total) { logger?.info?.({ alertas: total }, 'alertas enfileirados'); await mailer.drain(); }
      } catch (erro) {
        logger?.warn?.({ err: { message: erro.message } }, 'falha ao gerar alertas');
      }
    })().finally(() => { rodando = null; });
    return rodando;
  }

  const timer = setInterval(ciclo, intervaloMs); timer.unref();
  return { ciclo, parar: async () => { parado = true; clearInterval(timer); await rodando; } };
}
