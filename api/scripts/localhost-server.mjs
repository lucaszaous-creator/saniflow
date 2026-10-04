// Ambiente manual local: API real, respostas Supabase simuladas e dados fictícios.
// Não é execução de Auth/PostgREST/Storage reais. Somente loopback, sem credenciais externas.
import { buildLocalApp, localCredentials } from './localhost-app.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// O caminho do projeto fica dois níveis acima de api/scripts.
const root=resolve(fileURLToPath(new URL('../../',import.meta.url)),'site');
const localStateRoot=resolve(root,'../tmp/localhost');
const statePath=process.env.SANIFLOW_LOCAL_STATE_PATH
  ?resolve(localStateRoot,process.env.SANIFLOW_LOCAL_STATE_PATH)
  :resolve(localStateRoot,'state.json');
if(!statePath.startsWith(localStateRoot+sep)||extname(statePath)!=='.json'){
  throw new Error('A fixture local precisa ser um arquivo JSON dentro de tmp/localhost.');
}
const app=await buildLocalApp({statePath});
await app.listen({host:'127.0.0.1',port:8080});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.mp4':'video/mp4','.txt':'text/plain; charset=utf-8'};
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
    const path=resolve(root,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
    if(!path.startsWith(root+sep)){res.writeHead(403);return res.end();}
    let content=await readFile(path);
    if(path.endsWith('.html'))content=Buffer.from(content.toString()
      .replace(/<link[^>]*https:\/\/fonts\.[^>]*>/g,'')
      .replace('<title>','<title>TESTE LOCAL — '));
    res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff',
      // Mirror the production policy while allowing the explicit loopback API.
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"});res.end(req.method==='HEAD'?undefined:content);
  }catch{res.writeHead(404);res.end('Arquivo local não encontrado');}
});
server.listen(4173,'127.0.0.1',()=>console.log(`Portal http://localhost:4173/portal/ | API http://localhost:8080/health | Auth/banco/cobrança simulados: ${localCredentials.email} / ${localCredentials.senha} | Persistência ${statePath}`));
const stop=async()=>{server.close();await app.close();};
process.once('SIGINT',stop);process.once('SIGTERM',stop);
