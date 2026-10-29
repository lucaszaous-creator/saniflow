// PIN do aparelho da cozinha: a mesma regra de core/acesso/RegraDoPin.kt, com a
// tabela core/src/test/resources/regra-do-pin-casos.json conferida dos dois lados.
export const ERROS_DO_PIN=Object.freeze({
  FORMATO:'O PIN tem exatamente 6 números.',
  REPETIDO:'Não use o mesmo número repetido. Escolha um PIN mais difícil de adivinhar.',
  SEQUENCIA:'Não use uma sequência como 123456 ou 654321. Escolha um PIN mais difícil de adivinhar.'
});
const sequencia=(pin,passo)=>[...pin].every((d,i)=>i===0||d.charCodeAt(0)-pin.charCodeAt(i-1)===passo);
export function erroDoPin(pin){
  if(typeof pin!=='string'||!/^[0-9]{6}$/.test(pin))return 'FORMATO';
  if([...pin].every(d=>d===pin[0]))return 'REPETIDO';
  if(sequencia(pin,1)||sequencia(pin,-1))return 'SEQUENCIA';
  return null;
}
