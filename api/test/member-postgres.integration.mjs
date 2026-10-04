import pg from 'pg';
import { randomUUID } from 'node:crypto';

// Real PostgreSQL authorization/transactions. Auth Admin HTTP has independent
// SDK mocks; this test writes only fictional auth rows in the disposable DB.
export async function runMemberPostgresChecks({databaseUrl}){
  let database;try{database=new URL(databaseUrl);}catch{throw new Error('Execute pelo runner PostgreSQL localhost.');}
  if(!['postgres:','postgresql:'].includes(database.protocol)||!['localhost','127.0.0.1','[::1]'].includes(database.hostname)||database.username!=='saniflow_test'||database.search||database.hash)
    throw new Error('Execute pelo runner PostgreSQL localhost.');
  const pool=new pg.Pool({connectionString:databaseUrl,max:8,connectionTimeoutMillis:5000,statement_timeout:10000});
  const cases=[],check=(teste,passou)=>cases.push({teste,passou:Boolean(passou)});
  const sessions=new Map();
  async function asActor(id,sql,values=[]){
    const client=await pool.connect();
    try{
      await client.query('begin;set local role authenticated');
      await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[id,JSON.stringify({sub:id,session_id:sessions.get(id)})]);
      const result=await client.query(sql,values);await client.query('commit');return result.rows[0]?.value;
    }catch(error){await client.query('rollback');throw error;}finally{client.release();}
  }
  async function expectCode(id,sql,values,code){try{await asActor(id,sql,values);return false;}catch(error){return error.code===code;}}
  async function seedOrg(){
    const org=randomUUID(),admin=randomUUID(),session=randomUUID(),unit=randomUUID();sessions.set(admin,session);
    await pool.query('insert into auth.users(id,email)values($1,$2)',[admin,admin+'@example.invalid']);
    await pool.query("update public.profiles set display_name='Administrador PG' where id=$1",[admin]);
    await pool.query("insert into auth.sessions(id,user_id,not_after)values($1,$2,now()+interval '1 day')",[session,admin]);
    await pool.query("insert into public.organizations(id,name,slug)values($1,'Empresa PG fictícia',$2)",[org,'members-'+org]);
    await pool.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$2,'responsavelTecnica')",[org,admin]);
    await pool.query("insert into public.units(id,organization_id,name,segment)values($1,$2,'Cozinha PG','restaurante')",[unit,org]);
    await pool.query("insert into app_private.billing_accounts(organization_id,status,period_end)values($1,'trialing',extract(epoch from now()+interval '14 days')::bigint)",[org]);
    return {org,admin,session,unit};
  }
  const body=(unit,overrides={})=>({nome:'Membro PG',email:randomUUID()+'@example.invalid',perfil:'equipeCozinha',unidades:[{unidadeId:unit,modulos:['temperaturas']}],passwordProof:'a'.repeat(128),...overrides});
  const prepare=(admin,op,input)=>asActor(admin,'select public.prepare_member_creation($1,$2::jsonb)as value',[op,JSON.stringify(input)]);
  const finalize=(admin,op,id)=>asActor(admin,'select public.finalize_member_creation($1,$2)as value',[op,id]);
  const edit=(admin,member,overrides={})=>asActor(admin,'select public.save_organization_member($1,$2,$3,$4::jsonb)as value',[member.id,randomUUID(),member.versao,JSON.stringify({nome:member.nome,perfil:member.perfil,ativo:member.ativo,unidades:member.unidades,...overrides})]);
  async function provision(reservation,op,email,metadata){
    await pool.query('insert into auth.users(id,email,raw_app_meta_data)values($1,$2,$3::jsonb)',[reservation.usuarioId,email,JSON.stringify(metadata??{saniflowProvision:{organizationId:reservation.organizacaoId,operationId:op,nonce:reservation.nonce}})]);
  }
  try{
    const a=await seedOrg(),b=await seedOrg(),op=randomUUID(),input=body(a.unit);
    const reserved=await prepare(a.admin,op,input),again=await prepare(a.admin,op,input);
    check('Membros/PG reserva idempotente retorna UUID e nonce fixos',reserved.usuarioId===again.usuarioId&&reserved.nonce===again.nonce);
    await provision(reserved,op,input.email,{});
    check('Membros/PG Auth sem app metadata administrativo não pode ser adotado',await expectCode(a.admin,'select public.finalize_member_creation($1,$2)as value',[op,reserved.usuarioId],'42501'));
    await pool.query('update auth.users set raw_user_meta_data=$2::jsonb where id=$1',[reserved.usuarioId,JSON.stringify({saniflowProvision:{organizationId:a.org,operationId:op,nonce:reserved.nonce}})]);
    check('Membros/PG nonce em user metadata editável não autoriza provisionamento',await expectCode(a.admin,'select public.finalize_member_creation($1,$2)as value',[op,reserved.usuarioId],'42501'));
    await pool.query('update auth.users set raw_app_meta_data=$2::jsonb where id=$1',[reserved.usuarioId,JSON.stringify({saniflowProvision:{organizationId:a.org,operationId:op,nonce:randomUUID()}})]);
    check('Membros/PG app metadata com nonce incorreta não autoriza finalize',await expectCode(a.admin,'select public.finalize_member_creation($1,$2)as value',[op,reserved.usuarioId],'42501'));
    await pool.query('update auth.users set raw_app_meta_data=$2::jsonb where id=$1',[reserved.usuarioId,JSON.stringify({saniflowProvision:{organizationId:a.org,operationId:op,nonce:reserved.nonce}})]);
    const created=await finalize(a.admin,op,reserved.usuarioId),replay=await finalize(a.admin,op,reserved.usuarioId);
    check('Membros/PG finalize só aceita reserva correta e replay mantém versão1',created.membro.id===reserved.usuarioId&&replay.membro.versao===1);
    check('Membros/PG outra organização não finaliza nem edita o membro',await expectCode(b.admin,'select public.finalize_member_creation($1,$2)as value',[op,reserved.usuarioId],'42501')&&await expectCode(b.admin,'select public.save_organization_member($1,$2,1,$3::jsonb)as value',[reserved.usuarioId,randomUUID(),JSON.stringify({nome:'Intruso',perfil:'cliente',ativo:false,unidades:[]})],'42501'));
    check('Membros/PG reuso da operação com outros dados falha',await expectCode(a.admin,'select public.prepare_member_creation($1,$2::jsonb)as value',[op,JSON.stringify({...input,nome:'Alterado'})],'40001'));
    const c=await seedOrg();
    const attempts=await Promise.all(Array.from({length:4},async()=>{const operation=randomUUID(),input=body(c.unit);try{return {operation,input,reservation:await prepare(c.admin,operation,input)};}catch(error){return {error:error.code};}}));
    const accepted=attempts.filter(item=>item.reservation);
    check('Membros/PG quatro reservas concorrentes respeitam limite3 incluindo admin',accepted.length===2&&attempts.filter(item=>item.error==='54000').length===2);
    for(const item of accepted){await provision(item.reservation,item.operation,item.input.email);await finalize(c.admin,item.operation,item.reservation.usuarioId);}
    check('Membros/PG pendências e membros ativos não excedem a capacidade',await expectCode(c.admin,'select public.prepare_member_creation($1,$2::jsonb)as value',[randomUUID(),JSON.stringify(body(c.unit))],'54000'));
    const context=await asActor(a.admin,'select public.organization_members_context()as value');
    const admin=context.membros.find(item=>item.id===a.admin);
    check('Membros/PG último administrador não pode ser desativado ou rebaixado',await expectCode(a.admin,'select public.save_organization_member($1,$2,$3,$4::jsonb)as value',[a.admin,randomUUID(),admin.versao,JSON.stringify({nome:admin.nome,perfil:'cliente',ativo:true,unidades:[]})],'22023')&&await expectCode(a.admin,'select public.save_organization_member($1,$2,$3,$4::jsonb)as value',[a.admin,randomUUID(),admin.versao,JSON.stringify({nome:admin.nome,perfil:admin.perfil,ativo:false,unidades:[]})],'22023'));
    const memberSession=randomUUID();sessions.set(reserved.usuarioId,memberSession);
    await pool.query("insert into auth.sessions(id,user_id,not_after)values($1,$2,now()+interval '1 day')",[memberSession,reserved.usuarioId]);
    check('Membros/PG perfil de cozinha não administra membros',await expectCode(reserved.usuarioId,'select public.organization_members_context()as value',[],'42501'));
    const updated=await edit(a.admin,created.membro,{ativo:false});
    check('Membros/PG suspensão mantém histórico e revoga sessões de conta exclusiva',!updated.membro.ativo&&(await pool.query('select count(*)::int as n from auth.sessions where user_id=$1',[reserved.usuarioId])).rows[0].n===0);
    check('Membros/PG edição com versão antiga é recusada',await expectCode(a.admin,'select public.save_organization_member($1,$2,1,$3::jsonb)as value',[reserved.usuarioId,randomUUID(),JSON.stringify({nome:'Antigo',perfil:'cliente',ativo:true,unidades:[]})],'40001'));
    const shared=randomUUID(),sharedSession=randomUUID();
    await pool.query('insert into auth.users(id,email)values($1,$2)',[shared,shared+'@example.invalid']);
    await pool.query("update public.profiles set display_name='Conta compartilhada' where id=$1",[shared]);
    await pool.query("insert into public.organization_memberships(organization_id,user_id,role)values($1,$3,'cliente'),($2,$3,'cliente')",[a.org,b.org,shared]);
    await pool.query("insert into auth.sessions(id,user_id,not_after)values($1,$2,now()+interval '1 day')",[sharedSession,shared]);
    const sharedMember={id:shared,nome:'Conta compartilhada',perfil:'cliente',ativo:true,versao:1,unidades:[]};
    check('Membros/PG gestorA não altera nome global de usuário multiorg',await expectCode(a.admin,'select public.save_organization_member($1,$2,1,$3::jsonb)as value',[shared,randomUUID(),JSON.stringify({nome:'Nome imposto A',perfil:'cliente',ativo:true,unidades:[]})],'42501'));
    await edit(a.admin,sharedMember,{ativo:false});
    check('Membros/PG suspensãoA preserva vínculoB, nome e sessão globalB',(await pool.query("select m.status,p.display_name,(select count(*)::int from auth.sessions where user_id=$1)as sessions from public.organization_memberships m join public.profiles p on p.id=m.user_id where m.user_id=$1 and m.organization_id=$2",[shared,b.org])).rows.some(row=>row.status==='active'&&row.display_name==='Conta compartilhada'&&row.sessions===1));
    const unitBody={nome:'Outra cozinha',segmento:'restaurante',fuso:'America/Sao_Paulo'};
    check('Membros/PG limite de unidade1 bloqueia criação no fallback Essencial',await expectCode(a.admin,'select public.save_portal_unit($1,$2,$3,0,$4::jsonb)as value',[a.org,randomUUID(),randomUUID(),JSON.stringify(unitBody)],'54000'));
    await pool.query("update app_private.plan_capacity set price_id='price_MembersProfessionalFixture' where plan='profissional'");
    await pool.query("insert into app_private.billing_accounts(organization_id,status,price_id,period_end,checkout_plan)values($1,'active','price_MembersProfessionalFixture',extract(epoch from now()+interval '1 day')::bigint,'rede')",[a.org]);
    const upgraded=await asActor(a.admin,'select public.organization_members_context()as value');
    check('Membros/PG preço confirmado concede5/15 e checkout pendente não concedeRede',upgraded.limites.unidades===5&&upgraded.limites.membros===15&&upgraded.plano==='profissional');
    const newUnit=await asActor(a.admin,'select public.save_portal_unit($1,$2,$3,0,$4::jsonb)as value',[a.org,randomUUID(),randomUUID(),JSON.stringify(unitBody)]);
    check('Membros/PG upgrade confirmado permite criar unidade com versão e auditoria',newUnit.versao===1);
    await pool.query("update app_private.billing_accounts set price_id='price_UnknownFixture',checkout_plan='rede' where organization_id=$1",[a.org]);
    const unknown=await asActor(a.admin,'select public.organization_members_context()as value');
    check('Membros/PG preço desconhecido nunca amplia capacidade via checkout_plan',unknown.limites.membros===3&&unknown.limites.unidades===1);
    const audit=(await pool.query("select count(*)::int as n from public.audit_events where organization_id=$1 and entity='profissional' and actor_id=$2",[a.org,a.admin])).rows[0].n;
    check('Membros/PG criação e alterações têm auditoria sem duplicação de replay',audit===3);
  }catch(error){check('Membros/PG integração encerra sem erro inesperado '+(error.code||error.name),false);}
  finally{await pool.end();}
  return cases;
}
