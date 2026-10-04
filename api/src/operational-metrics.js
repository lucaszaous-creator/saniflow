import { timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const buckets = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 15, 30];
const excluded = new Set(['/health', '/ready', '/internal/metrics']);
const quote = value => JSON.stringify(String(value));

// No IDs, IPs, query strings, headers, payloads or account data become labels.
export function createOperationalMetrics() {
  const routes = new Map();
  let inFlight = 0;
  const started = new WeakMap();
  return {
    start(request) { started.set(request, performance.now()); inFlight++; },
    finish(request, statusCode) {
      const begin = started.get(request);
      if (begin === undefined) return;
      started.delete(request); inFlight = Math.max(0, inFlight - 1);
      const route = request.routeOptions?.url || '__unmatched__';
      if (excluded.has(route)) return;
      const method = ['GET','POST','PATCH','PUT','DELETE','HEAD','OPTIONS'].includes(request.method) ? request.method : 'OTHER';
      const status = Math.floor(statusCode / 100) + 'xx';
      const key = JSON.stringify([method, route, status]);
      // Even an unexpected dynamic route registration cannot grow this forever.
      const boundedKey = routes.has(key) || routes.size < 256 ? key : JSON.stringify(['OTHER','__overflow__',status]);
      let row = routes.get(boundedKey);
      if (!row) { const [m,r,s] = JSON.parse(boundedKey); row={method:m,route:r,status:s,count:0,sum:0,buckets:buckets.map(()=>0)}; routes.set(boundedKey,row); }
      const elapsed = Math.max(0, (performance.now()-begin)/1000);
      row.count++; row.sum += elapsed;
      buckets.forEach((limit,i)=>{ if(elapsed<=limit) row.buckets[i]++; });
    },
    render() {
      const lines = [
        '# HELP saniflow_http_requests_total Completed operational HTTP requests.',
        '# TYPE saniflow_http_requests_total counter',
        '# HELP saniflow_http_duration_seconds Operational HTTP duration.',
        '# TYPE saniflow_http_duration_seconds histogram'
      ];
      for (const row of routes.values()) {
        const labels = `method=${quote(row.method)},route=${quote(row.route)},status=${quote(row.status)}`;
        lines.push(`saniflow_http_requests_total{${labels}} ${row.count}`);
        buckets.forEach((limit,i)=>lines.push(`saniflow_http_duration_seconds_bucket{${labels},le="${limit}"} ${row.buckets[i]}`));
        lines.push(`saniflow_http_duration_seconds_bucket{${labels},le="+Inf"} ${row.count}`,
          `saniflow_http_duration_seconds_sum{${labels}} ${row.sum}`,
          `saniflow_http_duration_seconds_count{${labels}} ${row.count}`);
      }
      lines.push('# TYPE saniflow_http_in_flight gauge',`saniflow_http_in_flight ${inFlight}`,
        '# TYPE saniflow_process_uptime_seconds gauge',`saniflow_process_uptime_seconds ${process.uptime()}`,
        '# TYPE saniflow_process_rss_bytes gauge',`saniflow_process_rss_bytes ${process.memoryUsage().rss}`);
      return lines.join('\n')+'\n';
    }
  };
}

export function registerOperationalMetrics(app, env) {
  const token = env.METRICS_TOKEN;
  if (token && !/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new Error('METRICS_TOKEN precisa de 32 a 256 caracteres aleatórios base64url.');
  const metrics = createOperationalMetrics();
  app.addHook('onRequest', async request => metrics.start(request));
  app.addHook('onResponse', async (request,reply) => metrics.finish(request,reply.statusCode));
  app.addHook('onRequestAbort', async request => metrics.finish(request,499));
  app.get('/internal/metrics', {config:{rateLimit:{max:30,timeWindow:'1 minute'}}}, async (request,reply) => {
    const header = request.headers.authorization || '';
    const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
    const expected = Buffer.from(token || ''), actual = Buffer.from(supplied);
    if (!token || !expected.length || expected.length !== actual.length || !timingSafeEqual(expected,actual)) {
      return reply.code(404).send({message:'Recurso não encontrado.'});
    }
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(metrics.render());
  });
  return metrics;
}
