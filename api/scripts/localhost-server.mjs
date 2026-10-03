// Ambiente manual local: API real, respostas Supabase simuladas e dados fictícios.
// Não é execução de Auth/PostgREST/Storage reais. Somente loopback, sem credenciais externas.
import { buildApp } from '../src/server.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// O caminho do projeto fica dois níveis acima de api/scripts.
const root=resolve(fileURLToPath(new URL('../../',import.meta.url)),'site');
const user={id:'00000000-0000-0000-0000-000000000001',email:'teste@example.invalid'};
const org='00000000-0000-0000-0000-000000000010',unit='00000000-0000-0000-0000-000000000011';
const token=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.${Buffer.from('test-signature').toString('base64url')}`;
const profile={id:user.id,email:user.email,display_name:'Conta local fictícia'};
const membership={organization_id:org,user_id:user.id,role:'nutricionista',status:'active'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'http://localhost:54321',SUPABASE_PUBLIC_KEY:'sb_publishable_local_test',WEB_ORIGINS:'http://localhost:4173',PASSWORD_RECOVERY_URL:'http://localhost:4173/',COOKIE_SECURE:'true'},logger:false,
  fetchImplementation:async(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:input);
    if(url.pathname==='/auth/v1/token'){
      const body=JSON.parse(options.body||'{}');
      if(body.email!==user.email||body.password!=='LocalTeste123!')return json({msg:'Invalid credentials'},400);
      return json({access_token:token,refresh_token:'fake-local-refresh-token',token_type:'bearer',expires_in:3600,user});
    }
    if(url.pathname==='/auth/v1/user')return json(user);
    if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204});
    if(url.pathname==='/auth/v1/recover')return json({});
    if(url.pathname==='/rest/v1/rpc/account_context')return json({id:user.id,nome:profile.display_name,perfil:membership.role,organizacao:{id:org,nome:'Empresa fictícia local'}});
    if(url.pathname==='/rest/v1/profiles')return json(url.searchParams.has('id')&&url.searchParams.get('id').startsWith('eq.')?profile:[profile]);
    if(url.pathname==='/rest/v1/organization_memberships')return json([membership]);
    if(url.pathname==='/rest/v1/organizations')return json([{id:org,name:'Empresa fictícia local'}]);
    if(url.pathname==='/rest/v1/unit_memberships')return json([]);
    if(url.pathname==='/rest/v1/units')return json([{id:unit,organization_id:org,name:'Cozinha local de teste',segment:'restaurante',time_zone:'America/Sao_Paulo',active:true,version:1}]);
    if(url.pathname==='/rest/v1/rpc/portal_snapshot_json')return json({geradoEm:new Date().toISOString(),registros:{}});
    return json({message:'Operação fora da simulação local'},501);
  }});
await app.listen({host:'127.0.0.1',port:8080});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.mp4':'video/mp4','.txt':'text/plain; charset=utf-8'};
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const path=resolve(root,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
    if(!path.startsWith(root+sep)){res.writeHead(403);return res.end();}
    let content=await readFile(path);
    if(path.endsWith('portal-api.js'))content=Buffer.from(content.toString().replace("https://api.saniflow.com.br","http://localhost:8080"));
    if(path.endsWith('.html'))content=Buffer.from(content.toString()
      .replace(/<link[^>]*https:\/\/fonts\.[^>]*>/g,'')
      .replace('<title>','<title>TESTE LOCAL — '));
    res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff',
      // Mirror the production policy while allowing the explicit loopback API.
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self' http://localhost:8080; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"});res.end(content);
  }catch{res.writeHead(404);res.end('Arquivo local não encontrado');}
});
server.listen(4173,'127.0.0.1',()=>console.log('Portal http://localhost:4173/portal/ | API http://localhost:8080/health | Auth simulado: teste@example.invalid / LocalTeste123!'));
const stop=async()=>{server.close();await app.close();};
process.once('SIGINT',stop);process.once('SIGTERM',stop);
