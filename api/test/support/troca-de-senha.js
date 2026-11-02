// A3 (auditoria de 01/11/2026): a senha que o gestor define é provisória e as
// rotas de dados respondem 403 TROCA_DE_SENHA_OBRIGATORIA até a pessoa trocá-la.
// Os testes que só precisam do membro funcionando passam pela troca de verdade,
// pela API: entram com a provisória, trocam por outra e voltam à original
// (a troca recusa só repetir a senha atual), e seguem usando `senha`.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const origin='http://localhost:4173';
let ip=0;
export async function trocarSenhaProvisoria(app,{email,senha},{seNecessario=false}={}){
  // Endereço próprio: não gasta o limite de entrada por IP do teste.
  const remoteAddress=`198.51.100.${(ip++%250)+1}`;
  const entrada=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',remoteAddress,headers:{origin},payload:{email,senha}});
  assert.equal(entrada.statusCode,200,entrada.body);
  if(seNecessario&&entrada.json().trocaDeSenhaObrigatoria!==true)return;
  assert.equal(entrada.json().trocaDeSenhaObrigatoria,true,'o membro novo nasce com senha provisória');
  const headers={origin,cookie:entrada.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':entrada.json().csrfToken};
  const temporaria='Troca-'+randomBytes(6).toString('hex')+'!A1';
  for(const [senhaAtual,novaSenha] of [[senha,temporaria],[temporaria,senha]]){
    const troca=await app.inject({method:'POST',url:'/v1/web/acesso/trocar-senha',remoteAddress,headers,payload:{senhaAtual,novaSenha}});
    assert.equal(troca.statusCode,200,troca.body);
  }
}
