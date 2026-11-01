// Run explicitly by the operator. Secrets are read from stdin, never argv/logs.
import { randomUUID } from 'node:crypto';
import { databasePool,transaction } from '../src/postgres/database.js';
import { hashPassword } from '../src/postgres/passwords.js';
import { PAISES,idiomaValido } from '../src/paises.js';
let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>8192)throw new Error('Entrada excedida.');}
const body=JSON.parse(input);
if(!body.email||!body.nome||!body.empresa||!body.slug)throw new Error('Informe email, senha, nome, empresa e slug.');
// País e idioma da empresa (api/src/paises.js). Sem --pais, Brasil; sem --idioma, o do país.
const pais=String(body.pais||'BR').toUpperCase();
if(!Object.hasOwn(PAISES,pais))throw new Error('País não atendido: '+pais+'. Use um destes: '+Object.keys(PAISES).join(', ')+'.');
const idioma=body.idioma||PAISES[pais].idioma;
if(!idiomaValido(idioma))throw new Error('Idioma inválido: '+idioma+'. Use pt-BR ou es.');
const password=await hashPassword(body.senha),pool=databasePool(process.env.AUTH_DATABASE_URL,process.env,{role:'bopra_auth',max:1});
try{
 const organization=await transaction(pool,async c=>{
   const id=body.usuarioId||randomUUID(),org=body.organizacaoId||randomUUID();
   await c.query('insert into auth.users(id,email,password_hash,raw_user_meta_data) values($1,$2,$3,$4)',[id,body.email.trim().toLowerCase(),password,{display_name:body.nome}]);
   await c.query('select auth.provision_organization($1,$2,$3,$4,$5)',[id,org,body.empresa,body.slug,body.nome]);
   await c.query('select auth.set_organization_region($1,$2,$3)',[org,pais,idioma]);return org;
 });console.log(JSON.stringify({organizacaoId:organization,pais,idioma}));
}finally{await pool.end();}
