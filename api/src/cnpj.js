// CNPJ numérico de 14 dígitos com os dois dígitos verificadores (módulo 11).
// Sequências repetidas (00000000000000, 11111111111111...) passam na conta, mas
// não existem: são recusadas. O mesmo cálculo está em site/portal/portal.js.
export function cnpjValido(valor) {
  if (typeof valor !== 'string' || !/^\d{14}$/.test(valor) || /^(\d)\1{13}$/.test(valor)) return false;
  const digito = (base) => {
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += Number(base[base.length - 1 - i]) * (2 + (i % 8));
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const primeiro = digito(valor.slice(0, 12));
  return primeiro === Number(valor[12]) && digito(valor.slice(0, 13)) === Number(valor[13]);
}
