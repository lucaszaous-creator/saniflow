// Ambiente manual local: API real, respostas Supabase simuladas e dados fictícios.
// Não é execução de Auth/PostgREST/Storage reais. Somente loopback, sem credenciais externas.
import { buildLocalApp, localCredentials } from './localhost-app.mjs';
import { createServer } from 'node:http';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createLocalMailWeb } from './local-mail-web.mjs';
import { resolve,extname,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerLojas, preencherLojas } from '../../ferramentas/lojas.mjs';

// O caminho do projeto fica dois níveis acima de api/scripts.
const root=resolve(fileURLToPath(new URL('../../',import.meta.url)),'site');
const localStateRoot=resolve(root,'../tmp/localhost');
// Canonical product name; the old variable remains compatible with saved fixtures.
const configuredStatePath=process.env.BOPRA_LOCAL_STATE_PATH??process.env.SANIFLOW_LOCAL_STATE_PATH;
const statePath=configuredStatePath
  ?resolve(localStateRoot,configuredStatePath)
  :resolve(localStateRoot,'state.json');
if(!statePath.startsWith(localStateRoot+sep)||extname(statePath)!=='.json'){
  throw new Error('A fixture local precisa ser um arquivo JSON dentro de tmp/localhost.');
}
async function operatorKey(name){
  await mkdir(localStateRoot,{recursive:true});
  const path=resolve(localStateRoot,name);
  try{await writeFile(path,randomBytes(32).toString('base64url')+'\n',{mode:0o600,flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}
  const key=(await readFile(path,'utf8')).trim();
  if(!/^[A-Za-z0-9_-]{43}$/.test(key))throw new Error('Chave local incompatível. Revise o arquivo privado de operação.');
  return key;
}
const localMailKey=await operatorKey('local-mail.key'),metricsToken=await operatorKey('metrics.key');
// Só o servidor local de testes aceita outro limite global: a suíte e2e abre o
// portal dezenas de vezes por minuto do mesmo IP. A API publicada mantém 120.
const localRateLimit=Number(process.env.BOPRA_LOCAL_RATE_LIMIT||0);
// O mesmo vale para a entrada por IP (5 em 15 min na API publicada): os testes de
// equipe entram com contas novas da cozinha, todas do mesmo IP. O limite por
// conta (10 em 15 min) continua igual, e os testes de segurança da API conferem
// os valores publicados.
// Cadastro e edição de membros (30 em 15 min por IP na API publicada) seguem a
// mesma regra: desktop e celular rodam na mesma janela de 15 minutos, cada teste
// de equipe cadastra a própria pessoa e a desativa ao terminar.
// Segunda empresa local, no Chile e em espanhol: o e2e confere com ela o idioma
// que vem da conta e os serviços que dependem do país (api/src/paises.js).
const contaDoChile=Object.freeze({id:'6d1f2a40-6b1e-4c39-9a51-0c4f1d2e3a01',userId:'6d1f2a40-6b1e-4c39-9a51-0c4f1d2e3a02',
  email:'chile@example.invalid',senha:'LocalTeste123!',nome:'Cocina Andina (prueba local)',nomeAdmin:'Valentina Rojas',pais:'CL',idioma:'es'});
// Terceira empresa local: a fatura do Essencial foi recusada há 2 dias (tolerância
// de 7 dias, até 5 dias depois de o servidor subir) e ela tem 2 unidades ativas
// para o limite de 1. O e2e confere com ela os avisos de pagamento pendente e de
// equipe acima do limite (tests/assinatura-tolerancia.e2e.ts), sem mexer na
// assinatura da conta principal, que os outros testes usam.
const contaEmTolerancia=Object.freeze({id:'7a2e3b50-6c1f-4d2a-9b61-1d5e2f3a4b01',userId:'7a2e3b50-6c1f-4d2a-9b61-1d5e2f3a4b02',
  email:'tolerancia@example.invalid',senha:'LocalTeste123!',nome:'Cozinha em tolerância (teste local)',nomeAdmin:'Marina Prado',
  assinatura:{status:'past_due',plano:'essencial',pagamentoFalhouHaDias:2},unidades:['Cozinha central','Cozinha da filial']});
const app=await buildLocalApp({statePath,localMailKey,metricsToken,additionalOrganizations:[contaDoChile,contaEmTolerancia],...(localRateLimit>0?{globalRateLimitMax:localRateLimit,loginRateLimitMax:Math.min(localRateLimit,200),memberRateLimitMax:Math.min(localRateLimit,200),passwordChangeRateLimitMax:Math.min(localRateLimit,200)}:{})});
const mail=await createLocalMailWeb({recovery:app.localMailRecovery,adminKey:localMailKey});
await mail.listen({host:'127.0.0.1',port:8291});
await app.listen({host:'127.0.0.1',port:8080});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.mp4':'video/mp4','.webm':'video/webm','.vtt':'text/vtt; charset=utf-8','.jpg':'image/jpeg','.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8'};
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(pathname.startsWith('/v1/')||['/health','/ready'].includes(pathname)){
      const chunks=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>15*1024*1024){res.writeHead(413);return res.end();}chunks.push(chunk);}
      const headers={...req.headers};delete headers.host;delete headers.connection;delete headers['content-length'];
      // Same-origin GETs omit Origin in browsers. Only the loopback proxy can
      // supply it, and only when Fetch Metadata and Referer agree with Host.
      if(!headers.origin&&headers['sec-fetch-site']==='same-origin'){
        const expected=`http://${req.headers.host}`;
        try{if(['http://localhost:4173','http://127.0.0.1:4173'].includes(expected)&&new URL(headers.referer).origin===expected)headers.origin=expected;}catch{}
      }
      const response=await app.inject({method:req.method,url:req.url,headers,...(chunks.length?{payload:Buffer.concat(chunks)}:{})});
      res.writeHead(response.statusCode,response.headers);return res.end(response.rawPayload);
    }
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
    // QR da etiqueta (/l/<id do lote>): uma página só, que lê o id do endereço (como o rewrite do Caddyfile).
    const pagina=/^\/l\/[0-9a-f-]{36}$/i.test(pathname)?'/l/index.html':pathname;
    const path=resolve(root,'.'+(pagina.endsWith('/')?pagina+'index.html':pagina));
    if(!path.startsWith(root+sep)){res.writeHead(403);return res.end();}
    let content=await readFile(path);
    // Os botões das lojas entram como na publicação (ferramentas/lojas.mjs), a partir de site/lojas.json.
    if(path.endsWith('.html'))content=Buffer.from(preencherLojas(content.toString(),await lerLojas(root))
      .replace(/<link[^>]*https:\/\/fonts\.[^>]*>/g,'')
      .replace('<title>','<title>TESTE LOCAL — '));
    // Vídeo com Range, como o file_server do Caddy: sem ele o player não pula de capítulo.
    const faixa=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');
    const media=['.mp4','.webm'].includes(extname(path));
    if(media)res.setHeader('Accept-Ranges','bytes');
    if(media&&faixa&&(faixa[1]||faixa[2])){
      const total=content.length;
      const inicio=faixa[1]?Number(faixa[1]):Math.max(0,total-Number(faixa[2]));
      const fim=faixa[1]&&faixa[2]?Math.min(Number(faixa[2]),total-1):total-1;
      if(inicio>=total||inicio>fim){res.writeHead(416,{'Content-Range':`bytes */${total}`});return res.end();}
      res.writeHead(206,{'Content-Type':mime[extname(path)],'Content-Range':`bytes ${inicio}-${fim}/${total}`,'Content-Length':fim-inicio+1,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      return res.end(req.method==='HEAD'?undefined:content.subarray(inicio,fim+1));
    }
    res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff','X-Frame-Options':pathname==='/mobile-preview.html'?'SAMEORIGIN':'DENY',
      // Mirror the production policy while allowing the explicit loopback API.
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors "+(pathname==='/mobile-preview.html'?"'self'":"'none'")});res.end(req.method==='HEAD'?undefined:content);
  }catch{res.writeHead(404);res.end('Arquivo local não encontrado');}
});
server.listen(4173,'127.0.0.1',()=>console.log(`Portal http://localhost:4173/portal/ | API http://localhost:8080/health | Auth/banco/cobrança simulados: ${localCredentials.email} / ${localCredentials.senha} | Persistência ${statePath} | Caixa de teste http://localhost:8291 (chave privada em tmp/localhost/local-mail.key)`));
const stop=async()=>{server.close();await mail.close();await app.close();};
process.once('SIGINT',stop);process.once('SIGTERM',stop);
