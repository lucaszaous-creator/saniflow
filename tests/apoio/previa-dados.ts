// Dados fixos para a prévia flutuante (tests/previa-flutuante.e2e.ts).
//
// O estado do servidor é compartilhado pela suíte inteira: em vez de gravar,
// o teste lê o snapshot real da conta e devolve ao portal uma cópia com um
// lote vencido, um equipamento com uma leitura fora da faixa e uma não
// conformidade, pela rota interceptada no navegador.
const DIA = 86_400_000;
const isoSp = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

export const PREVIA = {
  lote: { codigo: 'L-PREVIA-01', produto: 'Molho branco da prévia', dono: 'Rita Prévia' },
  equipamento: { nome: 'Câmara da prévia', minimo: 0, maximo: 4, leitura: 7.4, pessoa: 'Caio Prévia', hora: '08:15' },
  nc: { titulo: 'Pia sem sabonete na área de preparo', acao: 'Repor sabonete e conferir no turno', responsavel: 'Ana Prévia' },
};

/** O snapshot real da conta (com a janela de 90 dias), lido pela sessão da página. */
export async function snapshotReal(browser: any): Promise<any> {
  return browser.evaluate(async () => (await fetch('/v1/portal/snapshot?dias=90', { credentials: 'include' })).json());
}

/** Cópia do snapshot com o lote, a leitura e a NC da prévia na primeira unidade. */
export function comDadosDaPrevia(base: any): { snap: any; hoje: string; prazo: string; preparo: string; validade: string; unidade: string } {
  const snap = structuredClone(base);
  const dados = snap.dados;
  const unidade = dados.units[0];
  const agora = Date.now();
  const preparo = isoSp(agora - 4 * DIA), validade = isoSp(agora - DIA), prazo = isoSp(agora + 2 * DIA);
  const equipamentoId = '9f1b6a52-0d3c-4e7a-9a51-7d1f00a0e001';
  const ncId = '9f1b6a52-0d3c-4e7a-9a51-7d1f00a0e003';
  const { lote, equipamento, nc } = PREVIA;
  dados.lots = [{
    id: lote.codigo, product: lote.produto, unit: unidade.name, prepared: preparo, expires: validade, status: 'Vencido', owner: lote.dono,
    validityOrigin: 'ORIGEM_INDISPONIVEL', _unitId: unidade.id, _recordId: '9f1b6a52-0d3c-4e7a-9a51-7d1f00a0e002', _version: 1, _quantidade: 2, _baixaMotivo: null,
  }, ...(dados.lots || [])];
  dados.equipment = [{ id: equipamentoId, name: equipamento.nome, unitId: unidade.id, unit: unidade.name, minimum: equipamento.minimo, maximum: equipamento.maximo, shifts: ['MANHA'], active: true, _version: 1 },
    ...(dados.equipment || [])];
  dados.temperatures = [{
    date: isoSp(agora), time: equipamento.hora, equipment: equipamento.nome, unit: unidade.name, value: equipamento.leitura, minimum: equipamento.minimo, maximum: equipamento.maximo,
    person: equipamento.pessoa, status: 'Acompanhar', correction: '', decision: null, _unitId: unidade.id, _recordId: '9f1b6a52-0d3c-4e7a-9a51-7d1f00a0e004', _version: 1, _equipmentId: equipamentoId,
  }, ...(dados.temperatures || [])];
  const linha = { title: nc.titulo, unit: unidade.name, section: 'Higiene das mãos', person: nc.responsavel, date: isoSp(agora - DIA), status: 'Pendente', severity: 'Alta', due: prazo,
    source: `NC #${ncId}`, _unitId: unidade.id, _recordId: ncId, _version: 1, _actionStatus: 'PENDENTE', _actionText: nc.acao };
  dados.issues = [{ id: ncId, ...linha }, ...(dados.issues || [])];
  dados.actions = [{ id: `A-${ncId}`, ...linha, title: nc.acao, issueTitle: nc.titulo }, ...(dados.actions || [])];
  return { snap, hoje: isoSp(agora), prazo, preparo, validade, unidade: unidade.name };
}
