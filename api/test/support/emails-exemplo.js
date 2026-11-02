// Mensagens de exemplo dos 7 e-mails, uma por tipo, com os campos da fila
// (auth.mail_outbox). Usadas pelos testes de unidade (test/emails.test.js) e
// pelo e2e em que o Jev confere cada e-mail na tela (tests/emails.e2e.ts).
// Dados fictícios.
export const PORTAL = 'https://app.bopra.example/portal/';
export const PREFERENCIAS = `${PORTAL}#settings`;

export const EXEMPLOS = [
  {
    id: 'recuperacao',
    titulo: 'Redefina sua senha',
    botao: 'Definir nova senha',
    mensagem: { email: 'ana@example.invalid', url: `${PORTAL}#recovery_token=exemplo-de-token` },
  },
  {
    id: 'boas_vindas',
    titulo: 'Você entrou na equipe de Cozinha Sul',
    botao: 'Entrar no Bopra',
    mensagem: { tipo: 'boas_vindas', email: 'ana@example.invalid', nome: 'Ana Souza', organizacao: 'Cozinha Sul', perfil: 'Nutricionista', url: PORTAL },
  },
  {
    id: 'convite',
    titulo: 'Seu convite para Cozinha Sul',
    botao: 'Aceitar convite',
    // 09/11/2026 17:30 UTC = 14:30 em São Paulo.
    mensagem: { tipo: 'convite', email: 'bruno@example.invalid', nome: 'Bruno Lima', organizacao: 'Cozinha Sul', perfil: 'Equipe da cozinha', convidadoPor: 'Ana Souza',
      expiraEm: '2026-11-09T17:30:00Z', fuso: 'America/Sao_Paulo', url: 'https://app.bopra.example/portal/convite.html#convite=exemplo-de-token-do-convite-0000000000000' },
  },
  {
    id: 'pedido_acesso',
    titulo: 'Pedido de acesso: Restaurante Bom Prato',
    botao: null,
    mensagem: { tipo: 'pedido_acesso', email: 'contato@bopra.example', nome: 'Carla Lima', empresa: 'Restaurante Bom Prato', contato: 'carla@example.invalid', telefone: '(11) 90000-0000',
      mensagem: 'Temos 3 unidades e queremos testar o registro de temperaturas.', recebidoEm: '2026-11-02T13:40:00Z' },
  },
  {
    id: 'alerta_temperatura',
    titulo: 'Temperatura fora da faixa: Geladeira 2',
    botao: 'Abrir temperaturas',
    mensagem: { tipo: 'alerta_temperatura', email: 'rt@example.invalid', unidade: 'Hospital Sul', equipamento: 'Geladeira 2', leitura: 7.8, minimo: 0, maximo: 5,
      em: '2026-11-02T12:15:00Z', autor: 'Júlia', url: `${PORTAL}#temperatures`, preferencias: PREFERENCIAS },
  },
  {
    id: 'resumo_validades',
    titulo: 'Validades do dia 02/11/2026',
    botao: 'Abrir validades e lotes',
    mensagem: { tipo: 'resumo_validades', email: 'rt@example.invalid', dia: '2026-11-02', url: `${PORTAL}#lots`, preferencias: PREFERENCIAS,
      lotes: [{ produto: 'Molho de tomate', codigo: 'L-0412', unidade: 'Centro', vence: '2026-11-01' }, { produto: 'Arroz cozido', codigo: 'L-0418', unidade: 'Centro', vence: '2026-11-03' }, { produto: 'Frango desfiado', codigo: 'L-0420', unidade: 'Hospital Sul', vence: '2026-11-02' }] },
  },
  {
    id: 'resumo_semanal',
    titulo: 'Semana de 26/10 a 01/11',
    botao: 'Abrir o painel',
    mensagem: { tipo: 'resumo_semanal', email: 'rt@example.invalid', organizacao: 'Consultoria Sul', url: `${PORTAL}#dashboard`, preferencias: PREFERENCIAS,
      resumo: { de: '2026-10-26', ate: '2026-11-01', visitas: { encerradas: 3, media: 82 }, naoConformidades: { abertas: 2, concluidas: 1, atrasadas: 1 },
        temperaturas: { leituras: 40, foraDaFaixa: 2, semAcao: 1 }, descartes: 1,
        atencao: [{ unidade: 'Cozinha Norte', motivos: ['1 não conformidade atrasada', '1 leitura fora da faixa sem ação'] }, { unidade: 'Hospital Sul', motivos: ['1 leitura fora da faixa sem ação'] }] } },
  },
];
