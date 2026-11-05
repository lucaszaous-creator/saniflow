// Modelos dos e-mails do Bopra: assunto, texto puro e HTML no padrão da
// landing (design-system/README.md): fundo papel morno, cartão branco bem
// arredondado, logotipo, título grande em Bricolage Grotesque com o destaque
// em acento e sublinhado âmbar, botão acento com brilho, selos de estado e,
// no alerta e no resumo semanal, um bloco escuro `noite` com o número
// principal. Cliente de e-mail não é navegador: layout em tabelas, CSS
// inline, nada de imagem remota (os clientes bloqueiam) e as fontes caem
// para Helvetica/Arial onde não estão instaladas (Gmail não carrega fonte).
// Cada mensagem da fila tem `tipo`; sem tipo é a recuperação de senha, o
// formato anterior da fila.
import { COR, RAIO, FONTE, BRILHO } from './cores.js';

const escapar = (valor) => String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const graus = (valor) => (valor === null || valor === undefined || valor === '' ? '—' : `${Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} °C`);
const dataHora = (iso, fuso = 'America/Sao_Paulo') => {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? '' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: fuso }).format(data);
};
// "09/11 às 14:30" no fuso da organização (validade do convite).
const diaEHora = (iso, fuso = 'America/Sao_Paulo') => {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';
  let partes;
  try { partes = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: fuso }).formatToParts(data).map((p) => [p.type, p.value])); }
  catch { return diaEHora(iso); }
  return `${partes.day}/${partes.month} às ${partes.hour}:${partes.minute}`;
};
const dataCurta = (iso) => { const [a, m, d] = String(iso || '').slice(0, 10).split('-'); return a && m && d ? `${d}/${m}/${a}` : String(iso || ''); };

// Pilhas de fonte: a do token primeiro, depois as que todo cliente tem.
const DISPLAY = `'${FONTE.display}','Helvetica Neue',Helvetica,Arial,sans-serif`;
const CORPO = `${FONTE.body},'Segoe UI',Helvetica,Arial,sans-serif`;
const MONO = `'${FONTE.mono}',Menlo,Consolas,monospace`;

// Modo escuro: Apple Mail, iOS e Outlook.com leem o <style>; o Gmail inverte
// as cores sozinho. As trocas mantêm contraste de 4,5:1 ou mais.
const ESTILO = `:root{color-scheme:light dark;supported-color-schemes:light dark}
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
a.e-botao:hover{background:${COR.acentoForte}!important}
@media (max-width:620px){.e-pad{padding-left:20px!important;padding-right:20px!important}.e-h1{font-size:28px!important;line-height:32px!important}.e-botao-t{width:100%!important}.e-botao{display:block!important}.e-numero{font-size:38px!important;line-height:42px!important}}
@media (prefers-color-scheme:dark){.e-fundo{background:${COR.noite}!important}.e-cartao{background:${COR.tinta2}!important;border-color:${COR.tinta3}!important}.e-tinta{color:${COR.papel}!important}.e-apoio{color:${COR.noiteTexto}!important}.e-linha{border-color:${COR.tinta3}!important}.e-destaque,.e-link{color:${COR.acentoFundo}!important}.e-pendencia{background:${COR.noite}!important}.e-noite{border-color:${COR.tinta3}!important}}
[data-ogsc] .e-tinta{color:${COR.papel}!important}[data-ogsc] .e-apoio{color:${COR.noiteTexto}!important}[data-ogsc] .e-destaque,[data-ogsc] .e-link{color:${COR.acentoFundo}!important}[data-ogsb] .e-fundo{background:${COR.noite}!important}[data-ogsb] .e-cartao{background:${COR.tinta2}!important}`;

// Crítico vem cheio; os outros em fundo claro com texto escuro da mesma cor.
const SELO = { critico: [COR.critico, COR.papel], ok: [COR.okFundo, COR.ok], atencao: [COR.atencaoFundo, COR.atencao] };
const selo = (texto, estado) => {
  const [fundo, cor] = SELO[estado];
  return `<span class="e-selo" data-estado="${estado}" style="display:inline-block;background:${fundo};color:${cor};font:600 13px/18px ${CORPO};padding:4px 11px;border-radius:999px;white-space:nowrap">${escapar(texto)}</span>`;
};

// Logotipo: "bopra" em Bricolage 800 com a folha verde, como o desenho da
// marca (site/brand/bopra-logotipo.svg), em texto para não depender de imagem.
const logotipo = `<span role="img" aria-label="Bopra" style="display:inline-block;white-space:nowrap"><span aria-hidden="true" style="display:inline-block;width:9px;height:13px;margin:0 2px 0 0;vertical-align:top;background:${COR.ok};border-radius:9px 0 9px 0"></span><span class="e-tinta" aria-hidden="true" style="font:800 28px/30px ${DISPLAY};letter-spacing:-1.2px;color:${COR.tinta}">bopra</span></span>`;

const botaoHtml = ({ texto, url }) => `<table role="presentation" class="e-botao-t" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 4px;border-collapse:separate"><tr><td align="center" bgcolor="${COR.acento}" style="background:${COR.acento};border-radius:14px;box-shadow:${BRILHO}"><a class="e-botao" href="${escapar(url)}" style="display:inline-block;min-width:200px;padding:15px 26px;font:700 16px/18px ${CORPO};color:${COR.papel};text-decoration:none;border-radius:14px;text-align:center">${escapar(texto)}</a></td></tr></table>`;

// Pré-cabeçalho: a frase que a caixa de entrada mostra ao lado do assunto.
// Fica oculto no corpo; os caracteres invisíveis depois dele impedem que o
// cliente complete a prévia com o resto do texto.
const preheaderHtml = (texto) => `<div class="preheader" style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${COR.papel2}">${escapar(texto)}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>`;

function moldura({ titulo, preheader, corpoHtml, botao, depoisDoBotao = '', rodape }) {
  const tituloTexto = titulo.antes + titulo.destaque;
  const tituloHtml = `${escapar(titulo.antes)}<span class="e-destaque" style="color:${COR.acento};border-bottom:4px solid ${COR.ambar};white-space:normal">${escapar(titulo.destaque)}</span>`;
  return `<!doctype html><html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapar(tituloTexto)}</title><style>${ESTILO}</style></head>
<body class="e-fundo" style="margin:0;padding:0;background:${COR.papel2};color:${COR.tinta};font-family:${CORPO}">
${preheaderHtml(preheader)}
<table role="presentation" class="e-fundo" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COR.papel2}" style="background:${COR.papel2}"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" class="e-cartao" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COR.papel}" style="max-width:600px;background:${COR.papel};border:1px solid ${COR.linha};border-radius:${RAIO.raio3}px;border-collapse:separate">
<tr><td class="e-pad" style="padding:32px 40px 0">${logotipo}</td></tr>
<tr><td class="e-pad e-tinta" style="padding:28px 40px 36px;font:400 16px/25px ${CORPO};color:${COR.tinta2}">
<h1 class="e-h1 e-tinta" style="margin:0 0 18px;font:800 34px/38px ${DISPLAY};letter-spacing:-1.2px;color:${COR.tinta}">${tituloHtml}</h1>
${corpoHtml}${botao ? botaoHtml(botao) : ''}${depoisDoBotao}
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px"><tr><td class="e-pad e-apoio rodape" style="padding:20px 40px 8px;font:400 13px/20px ${CORPO};color:${COR.tinta4}">${rodape || 'Você recebe este e-mail porque tem acesso a uma organização no Bopra.'}<br>Bopra · boas práticas e segurança alimentar.</td></tr></table>
</td></tr></table></body></html>`;
}

const p = (html, extra = '') => `<p class="e-tinta" style="margin:0 0 14px;color:${COR.tinta2}${extra}">${html}</p>`;

// Link para a pessoa escolher o que recebe; mensagens antigas da fila vêm sem ele.
const preferencias = (mensagem) => (mensagem.preferencias ? ` <a class="e-link" href="${escapar(mensagem.preferencias)}" style="color:${COR.tinta4};text-decoration:underline">Escolher o que recebo</a>.` : '');

// Tabela de rótulo e valor; `critico` pinta o valor, `mono` é para dado (°C, datas, códigos).
const tabela = (linhas) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:18px 0 6px;font:400 15px/21px ${CORPO}">${linhas.map(([rotulo, valor, op = {}]) => `<tr><td class="e-apoio e-linha" style="padding:10px 12px 10px 0;border-bottom:1px solid ${COR.linha};color:${COR.tinta4};width:44%;vertical-align:top">${escapar(rotulo)}</td><td class="${op.critico ? '' : 'e-tinta '}e-linha" style="padding:10px 0;border-bottom:1px solid ${COR.linha};font-weight:700;vertical-align:top;color:${op.critico ? COR.critico : COR.tinta}${op.mono ? `;font-family:${MONO};font-size:14px` : ''}">${escapar(valor)}</td></tr>`).join('')}</table>`;

// Bloco escuro com o número principal (um por e-mail, como o cartão `noite` da landing).
const blocoNoite = ({ numero, legenda, detalhe = '', seloHtml = '' }) => `<table role="presentation" class="e-noite" cellpadding="0" cellspacing="0" border="0" bgcolor="${COR.noite}" style="width:100%;margin:22px 0 8px;background:${COR.noite};border:1px solid ${COR.noite};border-radius:${RAIO.raio3}px;border-collapse:separate"><tr><td style="padding:24px 26px">
${seloHtml ? `<div style="margin:0 0 12px">${seloHtml}</div>` : ''}<div class="e-numero" style="font:800 46px/50px ${DISPLAY};letter-spacing:-1.6px;color:${COR.papel}">${escapar(numero)}</div>
<div style="margin:6px 0 0;font:600 16px/22px ${CORPO};color:${COR.papel}">${escapar(legenda)}</div>${detalhe ? `<div style="margin:4px 0 0;font:400 14px/20px ${CORPO};color:${COR.noiteTexto}">${detalhe}</div>` : ''}
</td></tr></table>`;

const plural = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;

export function renderizar(mensagem) {
  const tipo = mensagem.tipo || 'recuperacao';
  if (tipo === 'recuperacao') {
    return {
      assunto: 'Redefina sua senha Bopra',
      texto: `Para redefinir sua senha, abra ${mensagem.url} . O link expira em 30 minutos e só pode ser usado uma vez. Se você não pediu, ignore este e-mail: sua senha continua a mesma.`,
      html: moldura({
        titulo: { antes: 'Redefina sua ', destaque: 'senha' },
        preheader: 'O link vale por 30 minutos e só pode ser usado uma vez.',
        corpoHtml: p('Recebemos um pedido para redefinir a senha da sua conta no Bopra.') + `<div style="margin:0 0 14px">${selo('Vale por 30 minutos', 'atencao')} ${selo('Uso único', 'ok')}</div>` + p('Se você não pediu, ignore este e-mail: sua senha continua a mesma.'),
        botao: { texto: 'Definir nova senha', url: mensagem.url },
        depoisDoBotao: `<p class="e-apoio" style="margin:18px 0 0;font:400 13px/19px ${CORPO};color:${COR.tinta4}">Se o botão não abrir, copie este endereço no navegador:<br><a class="e-link" href="${escapar(mensagem.url)}" style="color:${COR.acento};word-break:break-all">${escapar(mensagem.url)}</a></p>`,
      }),
    };
  }
  if (tipo === 'boas_vindas') {
    return {
      assunto: `Seu acesso ao Bopra (${mensagem.organizacao})`,
      texto: `Olá, ${mensagem.nome}. ${mensagem.organizacao} criou seu acesso ao Bopra com o e-mail ${mensagem.email}. Entre em ${mensagem.url} com a senha provisória que recebeu de quem fez seu cadastro. No primeiro acesso, você cria a sua própria senha. Se não recebeu a senha, use "Esqueci minha senha" na tela de entrada.`,
      html: moldura({
        titulo: { antes: 'Você entrou na equipe de ', destaque: String(mensagem.organizacao ?? '') },
        preheader: `${mensagem.organizacao} criou seu acesso. Entre com a senha provisória e crie a sua no primeiro acesso.`,
        corpoHtml: p(`Olá, ${escapar(mensagem.nome)}. ${escapar(mensagem.organizacao)} criou seu acesso ao Bopra, onde a equipe registra temperaturas, validades, visitas e ações corretivas.`) + `<div style="margin:0 0 4px">${selo('Acesso criado', 'ok')}</div>` + tabela([['E-mail de acesso', mensagem.email], ['Perfil', mensagem.perfil || '—']]) + p(`Entre com a senha provisória que recebeu de quem fez seu cadastro. No primeiro acesso, você cria a sua própria senha. Se não recebeu, use <b>Esqueci minha senha</b> na tela de entrada.`, ';margin-top:14px'),
        botao: { texto: 'Entrar no Bopra', url: mensagem.url },
      }),
    };
  }
  if (tipo === 'convite') {
    // Convite da gestão (cadastro só por convite). O link leva o token no
    // fragmento (#convite=...), que não vai para o servidor nem para o Referer.
    const validade = diaEHora(mensagem.expiraEm, mensagem.fuso);
    const quem = String(mensagem.convidadoPor || 'A equipe');
    return {
      assunto: `${quem} convidou você para ${mensagem.organizacao} no Bopra`,
      texto: `Olá, ${mensagem.nome}. ${quem} convidou você para a equipe de ${mensagem.organizacao} no Bopra, com o perfil ${mensagem.perfil || '—'} e o e-mail ${mensagem.email}. Para aceitar e criar a sua senha, abra ${mensagem.url} . O convite vale até ${validade} e só pode ser usado uma vez. Se não esperava este convite, ignore este e-mail: sem aceitar, nenhuma conta é criada.`,
      html: moldura({
        titulo: { antes: 'Seu convite para ', destaque: String(mensagem.organizacao ?? '') },
        preheader: `${quem} convidou você para a equipe de ${mensagem.organizacao}. O convite vale até ${validade}.`,
        corpoHtml: p(`Olá, ${escapar(mensagem.nome)}. ${escapar(quem)} convidou você para a equipe de ${escapar(mensagem.organizacao)} no Bopra, onde a equipe registra temperaturas, validades, visitas e ações corretivas.`)
          + `<div style="margin:0 0 4px">${selo(`Vale até ${validade}`, 'atencao')} ${selo('Uso único', 'ok')}</div>`
          + tabela([['Organização', mensagem.organizacao], ['Convidado por', quem], ['E-mail de acesso', mensagem.email], ['Perfil', mensagem.perfil || '—']])
          + p('Ao aceitar, você escolhe a sua própria senha e já entra no painel.', ';margin-top:14px'),
        botao: { texto: 'Aceitar convite', url: mensagem.url },
        depoisDoBotao: `<p class="e-apoio" style="margin:18px 0 0;font:400 13px/19px ${CORPO};color:${COR.tinta4}">Se o botão não abrir, copie este endereço no navegador:<br><a class="e-link" href="${escapar(mensagem.url)}" style="color:${COR.acento};word-break:break-all">${escapar(mensagem.url)}</a></p>`,
        rodape: `Você recebe este e-mail porque ${escapar(quem)} convidou este endereço para ${escapar(mensagem.organizacao)}. Se não esperava, ignore: sem aceitar, nenhuma conta é criada.`,
      }),
    };
  }
  if (tipo === 'pedido_acesso') {
    // Pedido da landing para o comercial: começar a avaliação ou agendar uma
    // conversa. Tudo o que veio da pessoa é escapado.
    const conversa = mensagem.motivo === 'conversa';
    const linhas = [['Nome', mensagem.nome], ['Empresa', mensagem.empresa], ['E-mail', mensagem.contato], ['Telefone', mensagem.telefone || '—'],
      ...(conversa ? [['Melhor horário', mensagem.horario || 'não informado']] : []), ['Recebido em', dataHora(mensagem.recebidoEm), { mono: true }]];
    return {
      assunto: conversa ? `Agendar uma conversa sobre o Bopra: ${mensagem.empresa}` : `Pedido de acesso ao Bopra: ${mensagem.empresa}`,
      texto: `${linhas.map(([rotulo, valor]) => `${rotulo}: ${valor}`).join('\n')}\n\nMensagem:\n${mensagem.mensagem || '(sem mensagem)'}\n\nResponda a este e-mail para falar com ${mensagem.nome}.`,
      html: moldura({
        titulo: { antes: conversa ? 'Pedido de conversa: ' : 'Pedido de acesso: ', destaque: String(mensagem.empresa ?? '') },
        preheader: conversa
          ? `${mensagem.nome} quer agendar uma conversa sobre o Bopra. Responda a este e-mail para combinar o horário.`
          : `${mensagem.nome} pediu acesso ao Bopra pela página. Responda a este e-mail para falar com a pessoa.`,
        corpoHtml: p(conversa ? 'Chegou um pedido de conversa pela página do Bopra.' : 'Chegou um pedido de acesso pela página do Bopra.')
          + `<div style="margin:0 0 4px">${selo(conversa ? 'Agendar conversa' : 'Novo pedido', 'atencao')}</div>` + tabela(linhas)
          + `<div class="e-pendencia e-tinta" style="margin:16px 0 14px;padding:16px 18px;background:${COR.papel2};border-radius:${RAIO.raio2}px;color:${COR.tinta2};white-space:pre-wrap">${escapar(mensagem.mensagem || '(sem mensagem)')}</div>`
          + p(`Responda a este e-mail para falar com ${escapar(mensagem.nome)}.`),
        rodape: 'Pedido enviado pelo formulário de contato do site do Bopra.',
      }),
    };
  }
  if (tipo === 'alerta_temperatura') {
    const faixa = `${graus(mensagem.minimo)} a ${graus(mensagem.maximo)}`;
    return {
      assunto: `Alerta: ${mensagem.equipamento} a ${graus(mensagem.leitura)} (${mensagem.unidade})`,
      texto: `${mensagem.unidade}: ${mensagem.equipamento} marcou ${graus(mensagem.leitura)} em ${dataHora(mensagem.em)}, fora da faixa ${faixa}. Registrado por ${mensagem.autor || 'equipe'}. Registre a ação corretiva no Bopra: ${mensagem.url}`,
      html: moldura({
        titulo: { antes: 'Temperatura fora da faixa: ', destaque: String(mensagem.equipamento ?? '') },
        preheader: `${mensagem.equipamento} marcou ${graus(mensagem.leitura)} em ${mensagem.unidade}, fora da faixa ${faixa}. Registre a ação corretiva.`,
        corpoHtml: p('Uma leitura saiu da faixa cadastrada para o equipamento. Confira o equipamento e registre a ação corretiva.')
          + blocoNoite({ numero: graus(mensagem.leitura), legenda: `${mensagem.equipamento} · ${mensagem.unidade}`, detalhe: `Faixa cadastrada: ${escapar(faixa)}`, seloHtml: selo('Fora da faixa', 'critico') })
          + tabela([['Unidade', mensagem.unidade], ['Equipamento', mensagem.equipamento], ['Leitura', graus(mensagem.leitura), { critico: true, mono: true }], ['Faixa', faixa, { mono: true }], ['Quando', dataHora(mensagem.em), { mono: true }], ['Registrado por', mensagem.autor || 'equipe']]),
        botao: { texto: 'Abrir temperaturas', url: mensagem.url },
        rodape: 'Você recebe alertas porque é responsável técnica ou nutricionista desta organização no Bopra.' + preferencias(mensagem),
      }),
    };
  }
  if (tipo === 'resumo_validades') {
    // O mais urgente primeiro: vencidos, depois o que vence antes.
    const lotes = (Array.isArray(mensagem.lotes) ? mensagem.lotes : []).slice().sort((a, b) => String(a.vence ?? '').localeCompare(String(b.vence ?? '')));
    const vencido = (l) => l.vence < mensagem.dia;
    const vencidos = lotes.filter(vencido).length;
    const linhas = lotes.map((l) => `<tr><td class="e-linha" style="padding:12px 10px 12px 0;border-bottom:1px solid ${COR.linha};vertical-align:middle"><span class="e-tinta" style="font-weight:700;color:${COR.tinta}">${escapar(l.produto)}</span><br><span class="e-apoio" style="font-size:13px;color:${COR.tinta4}"><span style="font-family:${MONO}">${escapar(l.codigo)}</span> · ${escapar(l.unidade)}</span></td><td class="e-linha" align="right" style="padding:12px 0;border-bottom:1px solid ${COR.linha};vertical-align:middle">${vencido(l) ? selo(`Vencido em ${dataCurta(l.vence)}`, 'critico') : selo(`Vence ${dataCurta(l.vence)}`, 'atencao')}</td></tr>`).join('');
    const resumo = [vencidos ? selo(plural(vencidos, 'vencido', 'vencidos'), 'critico') : '', lotes.length - vencidos ? selo(`${lotes.length - vencidos} até amanhã`, 'atencao') : ''].filter(Boolean).join(' ');
    return {
      assunto: `Validades: ${lotes.length} ${lotes.length === 1 ? 'lote pede' : 'lotes pedem'} atenção hoje`,
      texto: `${lotes.length} lote(s) vencendo até amanhã ou já vencidos (${vencidos} vencido(s)):\n${lotes.map((l) => `- ${l.produto} (${l.codigo}, ${l.unidade}): ${vencido(l) ? 'vencido em' : 'vence'} ${dataCurta(l.vence)}`).join('\n')}\nDê baixa ou confira no Bopra: ${mensagem.url}`,
      html: moldura({
        titulo: { antes: 'Validades do dia ', destaque: dataCurta(mensagem.dia) },
        preheader: `${plural(lotes.length, 'lote vence', 'lotes vencem')} até amanhã ou já ${lotes.length === 1 ? 'venceu' : 'venceram'}; ${plural(vencidos, 'vencido', 'vencidos')}.`,
        corpoHtml: p(`${lotes.length} ${lotes.length === 1 ? 'lote vence' : 'lotes vencem'} até amanhã ou já ${lotes.length === 1 ? 'venceu' : 'venceram'}. Confira, dê baixa com o motivo ou ajuste a etiqueta.`)
          + (resumo ? `<div style="margin:0 0 6px">${resumo}</div>` : '')
          + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:10px 0 6px;font:400 15px/21px ${CORPO}">${linhas}</table>`,
        botao: { texto: 'Abrir validades e lotes', url: mensagem.url },
        rodape: 'Resumo diário enviado às responsáveis técnicas e nutricionistas da organização.' + preferencias(mensagem),
      }),
    };
  }
  if (tipo === 'resumo_semanal') {
    const r = mensagem.resumo || {};
    const n = (v) => Number(v) || 0;
    const periodo = `${dataCurta(r.de).slice(0, 5)} a ${dataCurta(r.ate).slice(0, 5)}`;
    const atencao = Array.isArray(r.atencao) ? r.atencao : [];
    const v = r.visitas || {}; const nc = r.naoConformidades || {}; const t = r.temperaturas || {};
    const media = v.media === null || v.media === undefined ? '—' : `${v.media}%`;
    const numeros = [
      ['Visitas encerradas', `${n(v.encerradas)} · nota média ${media}`],
      ['Não conformidades', `${n(nc.abertas)} abertas · ${n(nc.concluidas)} concluídas`],
      ['Atrasadas agora', String(n(nc.atrasadas)), { critico: n(nc.atrasadas) > 0 }],
      ['Leituras de temperatura', `${n(t.leituras)} · ${n(t.foraDaFaixa)} fora da faixa`],
      ['Fora da faixa sem ação', String(n(t.semAcao)), { critico: n(t.semAcao) > 0 }],
      ['Descartes', String(n(r.descartes))],
    ];
    const chamada = atencao.length
      ? `${plural(atencao.length, 'unidade pede', 'unidades pedem')} atenção`
      : 'nenhuma unidade com pendência';
    const listaHtml = atencao.length
      ? `<h2 class="e-tinta" style="margin:26px 0 10px;font:700 21px/26px ${DISPLAY};letter-spacing:-.6px;color:${COR.tinta}">Onde agir primeiro</h2>${atencao.map((a) => `<table role="presentation" class="e-pendencia" cellpadding="0" cellspacing="0" border="0" bgcolor="${COR.criticoFundo}" style="width:100%;margin:0 0 8px;background:${COR.criticoFundo};border-radius:${RAIO.raio2}px;border-collapse:separate"><tr><td style="padding:14px 16px;font:400 14px/20px ${CORPO}"><span class="e-tinta" style="font-weight:700;font-size:15px;color:${COR.tinta}">${escapar(a.unidade)}</span><br><span class="e-tinta" style="color:${COR.tinta2}">${escapar((a.motivos || []).join(' · '))}</span></td></tr></table>`).join('')}`
      : p('Nenhuma unidade terminou a semana com pendência aberta.', `;margin-top:14px;font-weight:700;color:${COR.ok}`);
    return {
      assunto: `Semana ${periodo} em ${mensagem.organizacao}: ${chamada}`,
      texto: `Resumo da semana de ${periodo} em ${mensagem.organizacao}.\n${numeros.map(([rotulo, valor]) => `- ${rotulo}: ${valor}`).join('\n')}\n${atencao.length ? `Onde agir primeiro:\n${atencao.map((a) => `- ${a.unidade}: ${(a.motivos || []).join('; ')}`).join('\n')}` : 'Nenhuma unidade terminou a semana com pendência aberta.'}\nAbra o painel: ${mensagem.url}${mensagem.preferencias ? `\nPara escolher o que recebe: ${mensagem.preferencias}` : ''}`,
      html: moldura({
        titulo: { antes: 'Semana de ', destaque: periodo },
        preheader: `${plural(n(v.encerradas), 'visita encerrada', 'visitas encerradas')}, ${n(nc.abertas)} não conformidades abertas e ${chamada} em ${mensagem.organizacao}.`,
        corpoHtml: p(`O que aconteceu em ${escapar(mensagem.organizacao)} de segunda a domingo.`)
          + blocoNoite({ numero: String(atencao.length), legenda: atencao.length === 1 ? 'unidade pede atenção' : 'unidades pedem atenção', detalhe: escapar(`${n(t.leituras)} leituras · ${n(v.encerradas)} visitas · nota média ${media}`), seloHtml: !atencao.length ? selo('Semana em dia', 'ok') : n(nc.atrasadas) > 0 ? selo(plural(n(nc.atrasadas), 'atrasada', 'atrasadas'), 'critico') : selo('Pendências abertas', 'atencao') })
          + tabela(numeros) + listaHtml,
        botao: { texto: 'Abrir o painel', url: mensagem.url },
        rodape: 'Resumo semanal enviado às responsáveis técnicas e nutricionistas da organização.' + preferencias(mensagem),
      }),
    };
  }
  throw new Error('Tipo de e-mail desconhecido: ' + tipo);
}
