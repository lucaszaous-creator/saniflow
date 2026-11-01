// Países atendidos e o que cada um libera.
//
// O idioma da tela e o país da empresa são coisas separadas: a pessoa troca o
// idioma quando quiser, e isso não libera nem esconde nada. O país é gravado na
// empresa por nós, na criação da conta (infra/deploy/instalar.sh --pais), e
// decide os serviços, a moeda, os fusos das unidades e o documento fiscal.
//
// Entram os países cujo idioma o sistema tem ativo: o Brasil (português) e os
// países hispânicos da América Latina (espanhol, es-419, o mesmo público do
// site em espanhol).
//
// Serviços que dependem do país:
// - legislacao: a biblioteca de normas é a brasileira (ANVISA, CVS, PNAE).
// - cnpj: CNPJ com dígito verificador na unidade, no cliente e no fornecedor.
// - uf: estado como UF brasileira na unidade.
// - assinaturaOnline: o checkout cobra em reais; nos outros países a
//   contratação é por proposta, até existir preço na moeda local.
// O resto do portal e do app vale para todos.

export const IDIOMAS = Object.freeze(['pt-BR', 'es']);

export const SERVICOS_COMUNS = Object.freeze([
  'dashboard', 'routines', 'issues', 'actions', 'agenda', 'reports', 'lots', 'temperatures', 'documents',
  'appcc', 'alergenos', 'manual', 'suppliers', 'units', 'products', 'team', 'clients', 'mural', 'trainings',
  'recall', 'ocorrencias', 'settings',
]);
export const SERVICOS_DO_BRASIL = Object.freeze(['legislacao', 'cnpj', 'uf', 'assinaturaOnline']);

const FUSOS_DO_BRASIL = ['America/Sao_Paulo', 'America/Manaus', 'America/Cuiaba', 'America/Rio_Branco', 'America/Noronha',
  'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Bahia', 'America/Porto_Velho', 'America/Boa_Vista',
  'America/Campo_Grande', 'America/Maceio', 'America/Araguaina', 'America/Santarem', 'America/Eirunepe'];

// codigo ISO 3166-1, nome em português e em espanhol, moeda ISO 4217, fusos
// IANA (o primeiro é o padrão) e o nome do documento fiscal da empresa.
const TABELA = [
  ['BR', 'Brasil', 'Brasil', 'pt-BR', 'BRL', FUSOS_DO_BRASIL, 'CNPJ'],
  ['AR', 'Argentina', 'Argentina', 'es', 'ARS', ['America/Argentina/Buenos_Aires', 'America/Argentina/Cordoba', 'America/Argentina/Mendoza', 'America/Argentina/Salta', 'America/Argentina/Ushuaia'], 'CUIT'],
  ['BO', 'Bolívia', 'Bolivia', 'es', 'BOB', ['America/La_Paz'], 'NIT'],
  ['CL', 'Chile', 'Chile', 'es', 'CLP', ['America/Santiago', 'America/Punta_Arenas', 'Pacific/Easter'], 'RUT'],
  ['CO', 'Colômbia', 'Colombia', 'es', 'COP', ['America/Bogota'], 'NIT'],
  ['CR', 'Costa Rica', 'Costa Rica', 'es', 'CRC', ['America/Costa_Rica'], 'Cédula jurídica'],
  ['CU', 'Cuba', 'Cuba', 'es', 'CUP', ['America/Havana'], 'NIT'],
  ['DO', 'República Dominicana', 'República Dominicana', 'es', 'DOP', ['America/Santo_Domingo'], 'RNC'],
  ['EC', 'Equador', 'Ecuador', 'es', 'USD', ['America/Guayaquil', 'Pacific/Galapagos'], 'RUC'],
  ['SV', 'El Salvador', 'El Salvador', 'es', 'USD', ['America/El_Salvador'], 'NIT'],
  ['GT', 'Guatemala', 'Guatemala', 'es', 'GTQ', ['America/Guatemala'], 'NIT'],
  ['HN', 'Honduras', 'Honduras', 'es', 'HNL', ['America/Tegucigalpa'], 'RTN'],
  ['MX', 'México', 'México', 'es', 'MXN', ['America/Mexico_City', 'America/Cancun', 'America/Merida', 'America/Monterrey', 'America/Chihuahua', 'America/Hermosillo', 'America/Mazatlan', 'America/Tijuana'], 'RFC'],
  ['NI', 'Nicarágua', 'Nicaragua', 'es', 'NIO', ['America/Managua'], 'RUC'],
  ['PA', 'Panamá', 'Panamá', 'es', 'USD', ['America/Panama'], 'RUC'],
  ['PY', 'Paraguai', 'Paraguay', 'es', 'PYG', ['America/Asuncion'], 'RUC'],
  ['PE', 'Peru', 'Perú', 'es', 'PEN', ['America/Lima'], 'RUC'],
  ['UY', 'Uruguai', 'Uruguay', 'es', 'UYU', ['America/Montevideo'], 'RUT'],
  ['VE', 'Venezuela', 'Venezuela', 'es', 'VES', ['America/Caracas'], 'RIF'],
];

export const PAISES = Object.freeze(Object.fromEntries(TABELA.map(([codigo, pt, es, idioma, moeda, fusos, documentoFiscal]) => [codigo, Object.freeze({
  codigo, nome: Object.freeze({ 'pt-BR': pt, es }), idioma, moeda, fusos: Object.freeze([...fusos]), documentoFiscal,
  servicos: Object.freeze(codigo === 'BR' ? [...SERVICOS_COMUNS, ...SERVICOS_DO_BRASIL] : [...SERVICOS_COMUNS]),
})])));

export const CODIGOS_DE_PAIS = Object.freeze(Object.keys(PAISES));

// País gravado que não está na tabela (não deveria existir: o banco só aceita
// estes códigos) cai no Brasil, que é o comportamento de antes desta regra.
export function paisDe(codigo) {
  return PAISES[codigo] ?? PAISES.BR;
}

export function idiomaValido(idioma) {
  return IDIOMAS.includes(idioma);
}

// O que a conta recebe: o país com os serviços e o idioma em vigor (o da
// pessoa, se ela escolheu; senão o padrão da empresa; senão o do país).
export function regiaoDaConta({ pais, idiomaDaEmpresa, idiomaDaPessoa }) {
  const p = paisDe(pais);
  const padrao = idiomaValido(idiomaDaEmpresa) ? idiomaDaEmpresa : p.idioma;
  return {
    pais: p.codigo, moeda: p.moeda, fusos: [...p.fusos], documentoFiscal: p.documentoFiscal, servicos: [...p.servicos],
    idiomaDaEmpresa: padrao, idiomaDaPessoa: idiomaValido(idiomaDaPessoa) ? idiomaDaPessoa : null,
    idioma: idiomaValido(idiomaDaPessoa) ? idiomaDaPessoa : padrao,
  };
}

export function temServico(regiao, servico) {
  return Array.isArray(regiao?.servicos) && regiao.servicos.includes(servico);
}
