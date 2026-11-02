// Local Auth adapter and in-memory message capture. No SMTP or external delivery.
// Recovery links are deliberately absent from state files, application logs and
// list responses. Restarting this adapter invalidates every outstanding link.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const response = (value, status = 200) => Response.json(value, { status });
const passwordIsValid = value => typeof value === 'string' && value.length >= 12 && value.length <= 128 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value);
const invalidRecovery = () => response({ msg: 'Recovery token expired or already used' }, 400);

export function createLocalMailRecovery({ findUser, isActive, createSession, commitPasswordReset, now = () => Date.now(), recoveryUrl = 'http://localhost:4173/portal/index.html', lifetimeMs = 30 * 60 * 1000, maxMessages = 100 } = {}) {
  const portal = new URL(recoveryUrl);
  if (portal.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(portal.hostname) || portal.port !== '4173' || portal.pathname !== '/portal/index.html' || portal.search || portal.hash || portal.username || portal.password) throw new Error('A recuperação local exige o portal em loopback na porta 4173.');
  if (!Number.isSafeInteger(lifetimeMs) || lifetimeMs < 1000 || lifetimeMs > 60 * 60 * 1000 || !Number.isSafeInteger(maxMessages) || maxMessages < 1 || maxMessages > 1000) throw new Error('Limites de captura local inválidos.');
  for (const fn of [findUser, isActive, createSession, commitPasswordReset]) if (typeof fn !== 'function') throw new Error('Callbacks da recuperação local obrigatórios.');
  const tokens = new Map(), messages = [], recoverySessions = new Map();
  const prune = () => {
    for (const [key, item] of tokens) if (item.expiresAt <= now()) tokens.delete(key);
    for (const [key, item] of recoverySessions) if (item.expiresAt <= now()) recoverySessions.delete(key);
  };
  const metadata = ({ id, recipient, createdAt, expiresAt, assunto }) => ({ id, destinatario: recipient, assunto: assunto || 'Recupere seu acesso à Bopra · teste local', criadoEm: new Date(createdAt).toISOString(), expiraEm: new Date(expiresAt).toISOString(), modo: 'captura-local-sem-envio' });
  return {
    list() { prune(); return messages.map(metadata); },
    read(id) {
      prune(); const message = messages.find(item => item.id === id);
      // Cartas sem token de recuperação (pedido de acesso, convite): o link do
      // convite vem como foi enviado; quem decide se ainda vale é a página do convite.
      if (message && !message.digest) return { ...metadata(message), texto: message.texto, ...(message.link ? { link: message.link } : {}), linkDisponivel: Boolean(message.link) };
      return message ? { ...metadata(message), link: message.link, texto: 'Você solicitou uma nova senha. Abra o link para definir sua senha. Se não solicitou, ignore. Esta mensagem foi capturada localmente e não foi enviada por e-mail.', linkDisponivel: tokens.has(message.digest) && isActive(tokens.get(message.digest).userId) } : null;
    },
    // Outras cartas: pedido de acesso da landing (sem link) e convite de membro
    // (com o link do convite, que vale 7 dias pela regra do próprio convite).
    capture({ recipient, assunto, texto, link, expiresAt }) {
      messages.unshift({ id: randomUUID(), recipient, createdAt: now(), expiresAt: expiresAt ?? now() + lifetimeMs, assunto: String(assunto).slice(0, 200), texto: String(texto).slice(0, 4000), ...(link ? { link: String(link) } : {}) });
      while (messages.length > maxMessages) { const old = messages.pop(); if (old.digest) tokens.delete(old.digest); }
    },
    clear() { tokens.clear(); messages.length = 0; recoverySessions.clear(); },
    async handleAuth({ url, method = 'GET', body = {}, token, session }) {
      prune();
      if (url.pathname === '/auth/v1/recover' && method === 'POST') {
        // The public HTTP response is identical for existing, inactive and absent
        // accounts. A suspended account cannot use recovery to restore access.
        const user = findUser(String(body.email || '').trim().toLowerCase());
        if (user && isActive(user.id)) {
          const raw = randomBytes(32).toString('base64url'), key = digest(raw), expiresAt = now() + lifetimeMs;
          for (const [old, item] of tokens) if (item.userId === user.id) tokens.delete(old);
          tokens.set(key, { userId: user.id, expiresAt });
          // Como o Supabase, respeita o redirect_to da API quando ele fica no portal.
          const requested = url.searchParams.get('redirect_to'), target = requested && URL.canParse(requested) && new URL(requested).origin === portal.origin ? new URL(requested) : portal;
          messages.unshift({ id: randomUUID(), recipient: user.email, createdAt: now(), expiresAt, digest: key, link: `${target.origin}${target.pathname}#recovery_token=${raw}` });
          while (messages.length > maxMessages) { const old = messages.pop(); if (old.digest) tokens.delete(old.digest); }
        }
        return response({});
      }
      if (url.pathname === '/auth/v1/verify' && method === 'POST' && body.type === 'recovery') {
        if (typeof body.token_hash !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.token_hash)) return invalidRecovery();
        const key = digest(body.token_hash), item = tokens.get(key);
        if (!item || !isActive(item.userId)) return invalidRecovery();
        // Consume synchronously before the first await so simultaneous redemptions
        // cannot both succeed. A failed redemption requires a fresh request.
        tokens.delete(key);
        const data = await createSession(item.userId);
        recoverySessions.set(data.access_token, { userId: item.userId, expiresAt: now() + 5 * 60 * 1000 });
        return response(data);
      }
      if (url.pathname === '/auth/v1/user' && method === 'PUT') {
        const verified = recoverySessions.get(token);
        if (!verified || verified.userId !== session?.user?.id || !isActive(verified.userId) || !passwordIsValid(body.password)) return response({ msg: 'Password update unavailable' }, 400);
        recoverySessions.delete(token);
        await commitPasswordReset(verified.userId, body.password);
        return response({ ...session.user });
      }
      return null;
    }
  };
}

// Operator-only API. The key is distinct from account/session credentials and
// must be supplied in Authorization, never in URLs. Keep the API bound to loopback.
export function registerLocalMailRoutes(app, { recovery, adminKey }) {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(adminKey || '')) throw new Error('Configure uma chave privada própria para a caixa local.');
  const key = Buffer.from(adminKey);
  const guard = async (request, reply) => {
    const supplied = Buffer.from(request.headers.authorization?.replace(/^Bearer /, '') || '');
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.ip);
    const host = /^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/.test(request.headers.host || '');
    if (!local || !host || request.headers.origin || supplied.length !== key.length || !timingSafeEqual(supplied, key)) return reply.code(401).send({ erro: 'Caixa local restrita ao operador.' });
    reply.header('Cache-Control', 'no-store').header('X-Saniflow-Email', 'captura-local-sem-envio');
  };
  const options = { preHandler: guard, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  app.get('/v1/local/emails', options, async () => ({ modo: 'captura-local-sem-envio', mensagens: recovery.list() }));
  app.get('/v1/local/emails/:id', options, async (request, reply) => {
    const message = recovery.read(request.params.id);
    return message || reply.code(404).send({ erro: 'Mensagem local não encontrada.' });
  });
  app.addHook('onClose', async () => recovery.clear());
}
