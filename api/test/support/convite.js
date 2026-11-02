// Cadastro só por convite (02/11/2026): os testes que precisam de um membro
// pronto passam pelo caminho real no simulador local. A gestão convida (POST
// /v1/portal/convites, sem senha), o link sai da caixa local (a mesma captura
// que a porta 8291 mostra), a pessoa aceita com a própria senha (POST
// /v1/web/convites/aceitar) e o membro volta como a resposta antiga de
// POST /v1/portal/membros: {statusCode, body, json() -> {membro}}.
// Falha no convite ou no aceite volta a própria resposta, com o status dela.
const origin='http://localhost:4173';
let ip=0;
export function linkDoConvite(app,email){
  const caixa=app.localMailRecovery;
  const alvo=String(email).trim().toLowerCase();
  const carta=caixa.list().find(item=>item.destinatario===alvo&&/convidou você/.test(item.assunto));
  const link=carta&&caixa.read(carta.id)?.link;
  if(!link)throw new Error(`nenhum convite na caixa local para ${alvo}`);
  return link;
}
export const tokenDoLink=link=>new URL(link).hash.replace(/^#convite=/,'');
export async function aceitarConvite(app,{token,senha},extra={}){
  // Endereço próprio: não gasta o limite por IP do teste.
  return app.inject({method:'POST',url:'/v1/web/convites/aceitar',remoteAddress:`203.0.113.${(ip++%250)+1}`,headers:{origin,...extra},payload:{token,senha}});
}
export async function convidarEAceitar(app,{headers,payload}){
  const {senha,...convite}=payload;
  const criado=await app.inject({method:'POST',url:'/v1/portal/convites',headers,payload:convite});
  if(criado.statusCode!==201&&criado.statusCode!==200)return criado;
  // 200 é a repetição da mesma operação: o convite já existia e não se aceita de novo.
  let aceito=null;
  if(criado.statusCode===201){
    aceito=await aceitarConvite(app,{token:tokenDoLink(linkDoConvite(app,convite.email)),senha});
    if(aceito.statusCode!==200)return aceito;
  }
  const lista=await app.inject({url:'/v1/portal/membros',headers});
  if(lista.statusCode!==200)return lista;
  const membro=lista.json().membros.find(item=>item.email===convite.email.trim().toLowerCase());
  if(!membro)return criado;
  const body=JSON.stringify({membro});
  return {statusCode:200,body,headers:aceito?.headers||criado.headers,json:()=>JSON.parse(body)};
}
