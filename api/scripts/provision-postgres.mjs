// Run explicitly by the operator. Input JSON comes from stdin, never argv/logs.
//
// Cadastro só por convite (02/11/2026): cria a organização (avaliação de 14
// dias) e um convite de uso único, válido por 7 dias, para a primeira
// responsável técnica. Ninguém define senha aqui: a pessoa abre o link e
// escolhe a dela. Com SMTP configurado, o convite vai para a fila de e-mail
// (a instância WORKER=1 da API envia); sem SMTP, o link sai só nesta saída,
// para o operador entregar por um canal seguro.
//
// Entrada: {"email","nome","empresa","slug","pais"?,"idioma"?,"organizacaoId"?}
// Rodar de novo com o mesmo organizacaoId (empresa ainda sem ninguém ativo)
// troca o link: o anterior deixa de valer.
import { randomUUID,randomBytes,createHash } from 'node:crypto';
import { databasePool } from '../src/postgres/database.js';
import { createMailer } from '../src/postgres/mail.js';
import { inviteLink } from '../src/member-management.js';
import { PAISES,idiomaValido } from '../src/paises.js';
let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>8192)throw new Error('Entrada excedida.');}
const body=JSON.parse(input);
if(body.senha)throw new Error('Não informe senha: a primeira responsável técnica escolhe a dela pelo convite.');
if(!body.email||!body.nome||!body.empresa||!body.slug)throw new Error('Informe email, nome, empresa e slug.');
if(!process.env.PASSWORD_RECOVERY_URL)throw new Error('Informe PASSWORD_RECOVERY_URL (o endereço do portal) para montar o link do convite.');
// País e idioma da empresa (api/src/paises.js). Sem --pais, Brasil; sem --idioma, o do país.
const pais=String(body.pais||'BR').toUpperCase();
if(!Object.hasOwn(PAISES,pais))throw new Error('País não atendido: '+pais+'. Use um destes: '+Object.keys(PAISES).join(', ')+'.');
const idioma=body.idioma||PAISES[pais].idioma;
if(!idiomaValido(idioma))throw new Error('Idioma inválido: '+idioma+'. Use pt-BR ou es.');
const token=randomBytes(32).toString('base64url'),hash=createHash('sha256').update(token).digest('hex');
const email=String(body.email).trim().toLowerCase(),org=body.organizacaoId||randomUUID();
const pool=databasePool(process.env.AUTH_DATABASE_URL,process.env,{role:'bopra_auth',max:1});
let mailer=null;
try{
  const c=await pool.connect();let invite;
  try{
    await c.query('begin');
    invite=(await c.query('select auth.provision_organization_invite($1,$2,$3,$4,$5,$6) as value',[org,body.empresa,body.slug,email,body.nome,hash])).rows[0].value;
    await c.query('select auth.set_organization_region($1,$2,$3)',[org,pais,idioma]);
    await c.query('commit');
  }catch(error){await c.query('rollback').catch(()=>{});throw error;}finally{c.release();}
  const link=inviteLink(process.env,token);
  mailer=await createMailer(process.env,pool,{worker:false});
  let enviado=false;
  if(mailer)enviado=await mailer.enqueue({tipo:'convite',email,nome:body.nome,organizacao:body.empresa,perfil:'Responsável técnica',convidadoPor:'Equipe Bopra',
    expiraEm:invite.expiraEm,fuso:PAISES[pais].fusos[0],url:link},{dedupeKey:'convite:'+invite.conviteId});
  console.log(JSON.stringify({organizacaoId:org,pais,idioma,conviteId:invite.conviteId,expiraEm:invite.expiraEm,enviado,link}));
}finally{await mailer?.close();await pool.end();}
