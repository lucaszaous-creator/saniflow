// Modelos dos e-mails do Bopra: assunto, texto puro e HTML com o visual da
// marca (cores do design system, sem imagens remotas, que os clientes de
// e-mail bloqueiam). Cada mensagem da fila tem `tipo`; sem tipo é a
// recuperação de senha, o formato anterior da fila.
const COR = { tinta: '#0B1324', cobalto: '#1D4ED8', papel: '#F6F5F0', linha: '#E3E4EA', alerta: '#B42318', ok: '#0B6B4C' };

const escapar = (valor) => String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const graus = (valor) => (valor === null || valor === undefined || valor === '' ? '—' : `${Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} °C`);
const dataHora = (iso, fuso = 'America/Sao_Paulo') => {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? '' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: fuso }).format(data);
};
const dataCurta = (iso) => { const [a, m, d] = String(iso || '').slice(0, 10).split('-'); return a && m && d ? `${d}/${m}/${a}` : String(iso || ''); };

function moldura({ titulo, corpoHtml, botao, rodape }) {
  const acao = botao ? `<p style="margin:28px 0 8px"><a href="${escapar(botao.url)}" style="display:inline-block;background:${COR.cobalto};color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">${escapar(botao.texto)}</a></p>` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapar(titulo)}</title></head>
<body style="margin:0;background:${COR.papel};font-family:Arial,Helvetica,sans-serif;color:${COR.tinta}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COR.papel};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid ${COR.linha};border-radius:14px">
<tr><td style="padding:22px 28px;border-bottom:1px solid ${COR.linha}"><span style="font-size:24px;font-weight:800;letter-spacing:-1px;color:${COR.tinta}">bopra</span></td></tr>
<tr><td style="padding:24px 28px 28px;font-size:15px;line-height:1.55">
<h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;color:${COR.tinta}">${escapar(titulo)}</h1>
${corpoHtml}${acao}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid ${COR.linha};font-size:12px;color:#55607A">${rodape || 'Você recebe este e-mail porque tem acesso a uma organização no Bopra.'}</td></tr>
</table></td></tr></table></body></html>`;
}

// Link para a pessoa escolher o que recebe; mensagens antigas da fila vêm sem ele.
const preferencias = (mensagem) => (mensagem.preferencias ? ` <a href="${escapar(mensagem.preferencias)}" style="color:#55607A">Escolher o que recebo</a>.` : '');

const tabela = (linhas) => `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px">${linhas.map(([rotulo, valor, destaque]) => `<tr><td style="padding:7px 0;border-bottom:1px solid ${COR.linha};color:#55607A;width:42%">${escapar(rotulo)}</td><td style="padding:7px 0;border-bottom:1px solid ${COR.linha};font-weight:700;${destaque ? `color:${COR.alerta}` : ''}">${escapar(valor)}</td></tr>`).join('')}</table>`;

export function renderizar(mensagem) {
  const tipo = mensagem.tipo || 'recuperacao';
  if (tipo === 'recuperacao') {
    const titulo = 'Redefina sua senha';
    return {
      assunto: 'Redefina sua senha Bopra',
      texto: `Para redefinir sua senha, abra ${mensagem.url} . O link expira em 30 minutos e só pode ser usado uma vez. Se você não pediu, ignore este e-mail: sua senha continua a mesma.`,
      html: moldura({ titulo, corpoHtml: '<p>Recebemos um pedido para redefinir a senha da sua conta. O link vale por 30 minutos e só pode ser usado uma vez.</p><p>Se você não pediu, ignore este e-mail: sua senha continua a mesma.</p>', botao: { texto: 'Definir nova senha', url: mensagem.url } }),
    };
  }
  if (tipo === 'boas_vindas') {
    const titulo = `Você entrou na equipe de ${mensagem.organizacao}`;
    return {
      assunto: `Seu acesso ao Bopra (${mensagem.organizacao})`,
      texto: `Olá, ${mensagem.nome}. ${mensagem.organizacao} criou seu acesso ao Bopra com o e-mail ${mensagem.email}. Entre em ${mensagem.url} com a senha provisória que recebeu de quem fez seu cadastro. No primeiro acesso, você cria a sua própria senha. Se não recebeu a senha, use "Esqueci minha senha" na tela de entrada.`,
      html: moldura({ titulo, corpoHtml: `<p>Olá, ${escapar(mensagem.nome)}. ${escapar(mensagem.organizacao)} criou seu acesso ao Bopra, onde a equipe registra temperaturas, validades, visitas e ações corretivas.</p>${tabela([['E-mail de acesso', mensagem.email], ['Perfil', mensagem.perfil || '—']])}<p>Entre com a senha provisória que recebeu de quem fez seu cadastro. No primeiro acesso, você cria a sua própria senha. Se não recebeu, use <b>Esqueci minha senha</b> na tela de entrada.</p>`, botao: { texto: 'Entrar no Bopra', url: mensagem.url } }),
    };
  }
  if (tipo === 'pedido_acesso') {
    // Pedido da landing para o comercial. Tudo o que veio da pessoa é escapado.
    const titulo = `Pedido de acesso: ${mensagem.empresa}`;
    const linhas = [['Nome', mensagem.nome], ['Empresa', mensagem.empresa], ['E-mail', mensagem.contato], ['Telefone', mensagem.telefone || '—'], ['Recebido em', dataHora(mensagem.recebidoEm)]];
    return {
      assunto: `Pedido de acesso ao Bopra: ${mensagem.empresa}`,
      texto: `${linhas.map(([rotulo, valor]) => `${rotulo}: ${valor}`).join('\n')}\n\nMensagem:\n${mensagem.mensagem || '(sem mensagem)'}\n\nResponda a este e-mail para falar com ${mensagem.nome}.`,
      html: moldura({ titulo, corpoHtml: `<p>Chegou um pedido de acesso pela página do Bopra.</p>${tabela(linhas)}<p style="white-space:pre-wrap">${escapar(mensagem.mensagem || '(sem mensagem)')}</p><p>Responda a este e-mail para falar com ${escapar(mensagem.nome)}.</p>`, rodape: 'Pedido enviado pelo formulário de contato do site do Bopra.' }),
    };
  }
  if (tipo === 'alerta_temperatura') {
    const faixa = `${graus(mensagem.minimo)} a ${graus(mensagem.maximo)}`;
    const titulo = `Temperatura fora da faixa: ${mensagem.equipamento}`;
    return {
      assunto: `Alerta: ${mensagem.equipamento} a ${graus(mensagem.leitura)} (${mensagem.unidade})`,
      texto: `${mensagem.unidade}: ${mensagem.equipamento} marcou ${graus(mensagem.leitura)} em ${dataHora(mensagem.em)}, fora da faixa ${faixa}. Registrado por ${mensagem.autor || 'equipe'}. Registre a ação corretiva no Bopra: ${mensagem.url}`,
      html: moldura({ titulo, corpoHtml: `<p>Uma leitura saiu da faixa cadastrada para o equipamento. Confira o equipamento e registre a ação corretiva.</p>${tabela([['Unidade', mensagem.unidade], ['Equipamento', mensagem.equipamento], ['Leitura', graus(mensagem.leitura), true], ['Faixa', faixa], ['Quando', dataHora(mensagem.em)], ['Registrado por', mensagem.autor || 'equipe']])}`, botao: { texto: 'Abrir temperaturas', url: mensagem.url }, rodape: 'Você recebe alertas porque é responsável técnica ou nutricionista desta organização no Bopra.' + preferencias(mensagem) }),
    };
  }
  if (tipo === 'resumo_validades') {
    const lotes = Array.isArray(mensagem.lotes) ? mensagem.lotes : [];
    const vencidos = lotes.filter((l) => l.vence < mensagem.dia).length;
    const titulo = `Validades do dia ${dataCurta(mensagem.dia)}`;
    const linhas = lotes.map((l) => `<tr><td style="padding:7px 6px 7px 0;border-bottom:1px solid ${COR.linha}">${escapar(l.produto)}<br><span style="font-size:12px;color:#55607A">${escapar(l.codigo)} · ${escapar(l.unidade)}</span></td><td style="padding:7px 0;border-bottom:1px solid ${COR.linha};font-weight:700;white-space:nowrap;${l.vence < mensagem.dia ? `color:${COR.alerta}` : ''}">${l.vence < mensagem.dia ? 'Vencido em ' : 'Vence '}${escapar(dataCurta(l.vence))}</td></tr>`).join('');
    return {
      assunto: `Validades: ${lotes.length} ${lotes.length === 1 ? 'lote pede' : 'lotes pedem'} atenção hoje`,
      texto: `${lotes.length} lote(s) vencendo até amanhã ou já vencidos (${vencidos} vencido(s)):\n${lotes.map((l) => `- ${l.produto} (${l.codigo}, ${l.unidade}): ${l.vence < mensagem.dia ? 'vencido em' : 'vence'} ${dataCurta(l.vence)}`).join('\n')}\nDê baixa ou confira no Bopra: ${mensagem.url}`,
      html: moldura({ titulo, corpoHtml: `<p>${lotes.length} ${lotes.length === 1 ? 'lote vence' : 'lotes vencem'} até amanhã ou já ${lotes.length === 1 ? 'venceu' : 'venceram'}. Confira, dê baixa com o motivo ou ajuste a etiqueta.</p><table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px">${linhas}</table>`, botao: { texto: 'Abrir validades e lotes', url: mensagem.url }, rodape: 'Resumo diário enviado às responsáveis técnicas e nutricionistas da organização.' + preferencias(mensagem) }),
    };
  }
  if (tipo === 'resumo_semanal') {
    const r = mensagem.resumo || {};
    const n = (v) => Number(v) || 0;
    const plural = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;
    const periodo = `${dataCurta(r.de).slice(0, 5)} a ${dataCurta(r.ate).slice(0, 5)}`;
    const atencao = Array.isArray(r.atencao) ? r.atencao : [];
    const v = r.visitas || {}; const nc = r.naoConformidades || {}; const t = r.temperaturas || {};
    const media = v.media === null || v.media === undefined ? '—' : `${v.media}%`;
    const numeros = [
      ['Visitas encerradas', `${n(v.encerradas)} · nota média ${media}`],
      ['Não conformidades', `${n(nc.abertas)} abertas · ${n(nc.concluidas)} concluídas`],
      ['Atrasadas agora', String(n(nc.atrasadas)), n(nc.atrasadas) > 0],
      ['Leituras de temperatura', `${n(t.leituras)} · ${n(t.foraDaFaixa)} fora da faixa`],
      ['Fora da faixa sem ação', String(n(t.semAcao)), n(t.semAcao) > 0],
      ['Descartes', String(n(r.descartes))],
    ];
    const titulo = `Semana de ${periodo}`;
    const chamada = atencao.length
      ? `${plural(atencao.length, 'unidade pede', 'unidades pedem')} atenção`
      : 'nenhuma unidade com pendência';
    const listaHtml = atencao.length
      ? `<h2 style="margin:22px 0 6px;font-size:16px">Onde agir primeiro</h2><table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px">${atencao.map((a) => `<tr><td style="padding:8px 0;border-bottom:1px solid ${COR.linha}"><b>${escapar(a.unidade)}</b><br><span style="color:#55607A">${escapar((a.motivos || []).join(' · '))}</span></td></tr>`).join('')}</table>`
      : `<p style="color:${COR.ok};font-weight:700">Nenhuma unidade terminou a semana com pendência aberta.</p>`;
    return {
      assunto: `Semana ${periodo} em ${mensagem.organizacao}: ${chamada}`,
      texto: `Resumo da semana de ${periodo} em ${mensagem.organizacao}.\n${numeros.map(([rotulo, valor]) => `- ${rotulo}: ${valor}`).join('\n')}\n${atencao.length ? `Onde agir primeiro:\n${atencao.map((a) => `- ${a.unidade}: ${(a.motivos || []).join('; ')}`).join('\n')}` : 'Nenhuma unidade terminou a semana com pendência aberta.'}\nAbra o painel: ${mensagem.url}${mensagem.preferencias ? `\nPara escolher o que recebe: ${mensagem.preferencias}` : ''}`,
      html: moldura({ titulo, corpoHtml: `<p>O que aconteceu em ${escapar(mensagem.organizacao)} de segunda a domingo.</p>${tabela(numeros)}${listaHtml}`, botao: { texto: 'Abrir o painel', url: mensagem.url },
        rodape: 'Resumo semanal enviado às responsáveis técnicas e nutricionistas da organização.' + preferencias(mensagem) }),
    };
  }
  throw new Error('Tipo de e-mail desconhecido: ' + tipo);
}
