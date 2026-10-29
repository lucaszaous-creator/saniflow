// Plano APPCC (docs/plano-ondas-1-4.md, item 16). Área própria, fora do
// portal.js: o portal só registra a área e chama render/bind.
//
// O plano é montado aqui, no navegador, a partir do que o portal já carregou
// (fichas técnicas, insumos, equipamentos, produtos) e do catálogo
// dados/appcc.json — o mesmo arquivo que o núcleo Kotlin empacota para o app.
// `gerar` espelha core/appcc/PlanoAppcc.kt passo a passo; os dois lados são
// conferidos com os mesmos casos (core/src/test/resources/appcc-casos.json,
// lidos por api/test/appcc.test.js e por PlanoAppccTest.kt).
//
// A validação da RT vira um documento da unidade (fluxo de Documentos e POPs):
// o PDF assinado é anexado e passa a valer como evidência, com vencimento.
(() => {
  'use strict';
  const ARQUIVO = 'dados/appcc.json?v=20261030-3';
  const PREFIXO_DOC = 'Plano APPCC';

  // ── Gerador (mesmo algoritmo de PlanoAppcc.kt) ─────────────────────────
  const normalizar = texto => String(texto ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function casa(termos, normalizado) {
    const palavras = normalizado.split(' ').filter(Boolean);
    return termos.some(termo => {
      const partes = termo.split(' ');
      for (let i = 0; i <= palavras.length - partes.length; i++) {
        if (partes.every((p, k) => p.endsWith('*') ? palavras[i + k].startsWith(p.slice(0, -1)) : palavras[i + k] === p)) return true;
      }
      return false;
    });
  }
  const numero = v => Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',');
  function faixa(minimo, maximo) {
    if (minimo != null && maximo != null) return `${numero(minimo)} a ${numero(maximo)} °C`;
    if (minimo != null) return `mínimo ${numero(minimo)} °C`;
    if (maximo != null) return `máximo ${numero(maximo)} °C`;
    return 'sem faixa';
  }
  const dataBr = iso => String(iso || '').split('-').reverse().join('/');
  function fnv1a(texto) {
    let h = 0x811c9dc5;
    for (const b of new TextEncoder().encode(texto)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }

  function gerar(cat, entrada, dataIso) {
    const un = entrada.unidade;
    const uf = String(un.uf || '').trim().toUpperCase() || null;
    const sp = uf === 'SP';
    const pendencias = [];
    const pendencia = (codigo, tipo, texto, alvoTipo, alvoId) => pendencias.push({ codigo, tipo, texto, alvoTipo, alvoId: alvoId ?? null });
    const ordem = cat.etapas.map(e => e.id);
    const etapaPorId = new Map(cat.etapas.map(e => [e.id, e]));
    const palavras = cat.palavras;
    const rotulosAlergenicos = Object.values(cat.alergenicos);

    const aplicarRegras = flags => {
      const etapas = new Set();
      for (const regra of cat.regras) {
        const vale = Object.entries(regra.quando).every(([chave, esperado]) => chave === 'conservacao' ? esperado.includes(flags.conservacao) : flags[chave] === esperado);
        if (vale) regra.incluir.forEach(id => etapas.add(id));
      }
      return etapas;
    };
    const ordenar = ids => {
      const conjunto = new Set(ids);
      const lista = ordem.filter(id => conjunto.has(id));
      if (lista.includes('resfriamento')) {
        const mover = cat.depoisDoResfriamento.filter(id => lista.includes(id));
        const resto = lista.filter(id => !mover.includes(id));
        resto.splice(resto.indexOf('resfriamento') + 1, 0, ...mover);
        return resto;
      }
      return lista;
    };
    const rotuloConservacao = c => ({ CONGELADO: 'congelada', RESFRIADO: 'resfriada', AMBIENTE: 'em temperatura ambiente', DESCONGELAMENTO: 'em descongelamento' })[c] || String(c).toLowerCase();
    const ordenarAlergenicos = codigos => {
      const conhecidos = Object.keys(cat.alergenicos).filter(k => codigos.includes(k));
      const outros = [...new Set(codigos.filter(c => !(c in cat.alergenicos)))];
      return [...conhecidos, ...outros].map(c => cat.alergenicos[c] ?? c.toLowerCase());
    };
    const familia = (coccao, resfriamento, quente, frio, hortifrutiCru) =>
      coccao && resfriamento && quente ? 'COZIDA_REAQUECIDA' : coccao && quente ? 'COZIDA_QUENTE' : coccao && frio ? 'COZIDA_FRIA'
        : coccao ? 'COZIDA_GUARDADA' : hortifrutiCru ? 'CRUA_HORTIFRUTI' : frio ? 'PRONTA_FRIA' : 'ARMAZENADA';
    const normaAplicavel = id => {
      const n = cat.normas[id];
      if (n.ambito === 'federal') return true;
      return sp && (!n.vigenteAte || dataIso <= n.vigenteAte);
    };

    if (!uf) pendencia('UNIDADE_SEM_UF', 'dado', `Informe a UF de «${un.nome}»: sem ela o plano usa só os limites federais.`, 'unidade', un.id);
    const fichas = (entrada.fichas || []).filter(f => f.ativa !== false);
    if (!fichas.length) pendencia('SEM_FICHAS', 'dado', 'Nenhuma ficha técnica ativa nesta unidade. O plano traz só as etapas comuns à cozinha; cadastre as fichas para montar o fluxo de cada preparação.', 'ficha', null);
    const insumos = new Map((entrada.insumos || []).map(i => [i.id, i]));
    const itens = [];

    for (const f of fichas) {
      const passos = f.passos || [], ingredientesDaFicha = f.ingredientes || [];
      const preparo = normalizar(passos.map(p => p.descricao).join(' '));
      const ingredientes = normalizar(ingredientesDaFicha.map(i => i.nome).join(' '));
      const coccao = casa(palavras.coccao, preparo);
      const resfrTexto = casa(palavras.resfriamento, preparo);
      const quenteTexto = casa(palavras.servidoQuente, preparo);
      const frioTexto = casa(palavras.servidoFrio, preparo);
      const higTexto = casa(palavras.higienizacao, preparo);
      const temHortifruti = casa(palavras.hortifruti, ingredientes);
      const conservacao = f.conservacao || null;
      let quente = quenteTexto, frio = frioTexto, deduzido = null;
      if (!quenteTexto && !frioTexto) {
        if (coccao) { quente = true; deduzido = 'quente'; }
        else if (conservacao === 'RESFRIADO') { frio = true; deduzido = 'frio'; }
      }
      const guardadaFria = ['RESFRIADO', 'CONGELADO', 'DESCONGELAMENTO'].includes(conservacao);
      const resfriamento = resfrTexto || (coccao && guardadaFria) || (coccao && frio);
      const hortifrutiCru = higTexto || (!coccao && temHortifruti);
      const codigos = ingredientesDaFicha.filter(i => i.insumoId && insumos.has(i.insumoId)).flatMap(i => insumos.get(i.insumoId).alergenicos || []);
      const semInsumo = ingredientesDaFicha.filter(i => !i.insumoId || !insumos.has(i.insumoId)).length;

      if (!passos.length) pendencia('FICHA_SEM_MODO_DE_PREPARO', 'dado', `«${f.nome}» não tem modo de preparo: as etapas saíram só da conservação. Descreva o preparo para o plano incluir cocção, resfriamento e serviço.`, 'ficha', f.id);
      if (semInsumo > 0) pendencia('INGREDIENTE_SEM_INSUMO', 'dado', `«${f.nome}» tem ${semInsumo === 1 ? '1 ingrediente' : `${semInsumo} ingredientes`} sem insumo cadastrado; os alergênicos podem estar incompletos.`, 'ficha', f.id);
      if (deduzido) pendencia('SERVICO_DEDUZIDO', 'conferir', `«${f.nome}»: o serviço ${deduzido} foi deduzido ${deduzido === 'quente' ? 'da cocção' : 'da conservação'}. Escreva «servir quente» ou «servir frio» no modo de preparo para confirmar.`, 'ficha', f.id);
      if (conservacao === 'RESFRIADO' && f.validadeEmDias != null) {
        const limite = sp && coccao ? cat.validade.resfriadoDiasSpPosCoccao : cat.validade.resfriadoDiasFederal;
        const fonte = sp && coccao ? cat.validade.fonteSp : cat.validade.fonteFederal;
        if (f.validadeEmDias > limite) pendencia('VALIDADE_ACIMA_DO_LIMITE', 'conferir', `«${f.nome}»: validade de ${f.validadeEmDias} dias resfriada passa do limite de ${limite} dias (${fonte}). Confirme o prazo.`, 'ficha', f.id);
      }

      const fatos = [];
      fatos.push(coccao ? 'Cocção encontrada no modo de preparo.' : !passos.length ? 'Sem modo de preparo cadastrado.' : 'Sem cocção no modo de preparo.');
      fatos.push(conservacao ? `Guardada ${rotuloConservacao(conservacao)}, conforme a ficha.` : 'Ficha sem forma de conservação.');
      if (resfriamento) fatos.push(resfrTexto ? 'Resfriamento citado no modo de preparo.' : coccao && guardadaFria ? `Resfriamento deduzido: cozida e guardada ${rotuloConservacao(conservacao)}.` : 'Resfriamento deduzido: cozida e servida fria.');
      if (quenteTexto && frioTexto) fatos.push('Servida quente e fria, conforme o modo de preparo.');
      else if (quenteTexto) fatos.push('Servida quente, conforme o modo de preparo.');
      else if (frioTexto) fatos.push('Servida fria, conforme o modo de preparo.');
      else if (deduzido === 'quente') fatos.push('Servida quente, deduzido da cocção: confirme.');
      else if (deduzido === 'frio') fatos.push('Servida fria, deduzido da conservação: confirme.');
      if (hortifrutiCru) fatos.push(higTexto ? 'Higienização citada no modo de preparo.' : 'Hortifrúti cru entre os ingredientes.');

      itens.push({
        id: f.id, tipo: 'ficha', preparoConhecido: passos.length > 0, nome: f.nome, familia: familia(coccao, resfriamento, quente, frio, hortifrutiCru), conservacao,
        servico: quente && frio ? 'quente e frio' : quente ? 'quente' : frio ? 'frio' : null,
        alergenicos: ordenarAlergenicos(codigos), fatos, passosCriticos: passos.filter(p => p.critico).map(p => p.descricao),
        fluxo: ordenar(aplicarRegras({ conservacao, coccao, resfriamento, servidoQuente: quente, servidoFrio: frio, hortifrutiCru }))
      });
    }

    const idsDeFicha = new Set(fichas.map(f => f.id));
    const conservacoes = ['CONGELADO', 'RESFRIADO', 'AMBIENTE', 'DESCONGELAMENTO'];
    for (const p of (entrada.produtos || []).filter(p => p.ativo !== false)) {
      const regras = p.regras || {};
      if (!Object.keys(regras).length) pendencia('PRODUTO_SEM_REGRA', 'dado', `«${p.nome}» não tem regra de validade cadastrada.`, 'produto', p.id);
      const resfriado = regras.RESFRIADO;
      if (resfriado && resfriado.unidade === 'DIAS' && resfriado.quantidade > cat.validade.resfriadoDiasFederal)
        pendencia('VALIDADE_ACIMA_DO_LIMITE', 'conferir', `«${p.nome}»: regra de ${resfriado.quantidade} dias resfriado passa do limite de ${cat.validade.resfriadoDiasFederal} dias para preparado a 4 °C (${cat.validade.fonteFederal}). Confirme se o prazo vem do fabricante.`, 'produto', p.id);
      if (p.fichaId && idsDeFicha.has(p.fichaId)) continue;
      const presentes = conservacoes.filter(c => c in regras);
      if (!presentes.length) continue;
      const etapas = new Set();
      presentes.forEach(c => aplicarRegras({ conservacao: c, coccao: false, resfriamento: false, servidoQuente: false, servidoFrio: false, hortifrutiCru: false }).forEach(id => etapas.add(id)));
      itens.push({ id: p.id, tipo: 'produto', preparoConhecido: false, nome: p.nome, familia: 'ARMAZENADA', conservacao: presentes[0], servico: null, alergenicos: [],
        fatos: [`Sem ficha técnica: etapas pela regra de validade (${presentes.map(rotuloConservacao).join(', ')}).`], passosCriticos: [], fluxo: ordenar(etapas) });
    }

    const classificados = (entrada.equipamentos || []).filter(e => e.ativo !== false).map(e => {
      const textoFaixa = faixa(e.minimo, e.maximo);
      if (e.minimo == null && e.maximo == null) {
        pendencia('EQUIPAMENTO_SEM_FAIXA', 'dado', `«${e.nome}» não tem faixa de temperatura. Informe o mínimo e o máximo para ele entrar no monitoramento.`, 'equipamento', e.id);
        return { e, uso: null };
      }
      const nome = normalizar(e.nome);
      const uso = cat.equipamentos.find(u =>
        (u.maximoAte == null || (e.maximo != null && e.maximo <= u.maximoAte)) &&
        (u.minimoDe == null || (e.minimo != null && e.minimo >= u.minimoDe)) &&
        (!(u.nomes || []).length || casa(u.nomes, nome))) || null;
      if (!uso) pendencia('EQUIPAMENTO_FAIXA_INDEFINIDA', 'dado', `A faixa de «${e.nome}» (${textoFaixa}) não indica se é refrigeração, congelamento ou manutenção a quente. Revise o mínimo e o máximo.`, 'equipamento', e.id);
      else if (normaAplicavel(uso.limite.norma)) {
        const l = uso.limite;
        const fora = l.tipo === 'maximo' ? e.maximo == null || e.maximo > l.valor : e.minimo == null || e.minimo < l.valor;
        if (fora) pendencia('FAIXA_FORA_DO_LIMITE', 'conferir', `A faixa de «${e.nome}» (${textoFaixa}) não cumpre o limite de ${l.texto}. Revise a faixa ou confirme o uso do equipamento.`, 'equipamento', e.id);
      }
      return { e, uso };
    });

    const incluidas = new Set();
    itens.forEach(i => i.fluxo.forEach(id => incluidas.add(id)));
    classificados.forEach(c => c.uso?.etapas.forEach(id => incluidas.add(id)));
    cat.sempre.forEach(id => incluidas.add(id));
    if (cat.transporteNosSegmentos.includes(String(un.segmento || '').toUpperCase())) {
      incluidas.add('transporte');
      pendencia('TRANSPORTE_DEDUZIDO', 'conferir', `«${un.nome}» é de catering: o plano incluiu o transporte de refeições. Confirme com a cozinha.`, 'unidade', un.id);
    }

    const turnosRotulo = { MANHA: 'manhã', TARDE: 'tarde', NOITE: 'noite' };
    const juntarE = lista => lista.length <= 1 ? lista.join('') : `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}`;
    const equipamentos = classificados.map(({ e, uso }) => ({ id: e.id, nome: e.nome, faixa: faixa(e.minimo, e.maximo), uso: uso?.uso ?? null, usoRotulo: uso?.rotulo ?? null,
      turnos: juntarE((e.turnos || []).map(t => turnosRotulo[t] ?? String(t).toLowerCase())) }));

    const todosAlergenicos = itens.flatMap(i => i.alergenicos);
    const usosAvisados = new Set();
    let n = 0;
    const etapas = ordem.filter(id => incluidas.has(id)).map(id => {
      const e = etapaPorId.get(id);
      const naEtapa = itens.filter(i => i.fluxo.includes(id));
      const eqs = e.equipamento ? equipamentos.filter(q => q.uso === e.equipamento) : [];
      const a = e.arvore;
      let pcc, respostas;
      if (!a.significativo) { pcc = false; respostas = 'Perigo controlado pelos pré-requisitos (Boas Práticas e POP): não é PCC.'; }
      else if (a.p2 === true) { pcc = true; respostas = 'P1 sim: há medida de controle. P2 sim: a etapa foi feita para eliminar ou reduzir o perigo a nível aceitável.'; }
      else if (a.p3 === false) { pcc = false; respostas = 'P1 sim. P2 não. P3 não: o perigo não chega a nível inaceitável nesta etapa.'; }
      else if (a.p4 === false) { pcc = true; respostas = 'P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 não: nenhuma etapa seguinte elimina o perigo.'; }
      else if (a.p4 === 'etapaSeguinte') {
        // Só conta quem tem modo de preparo: sem ele não se sabe o que vem depois.
        const comFicha = naEtapa.filter(i => i.preparoConhecido);
        const semEliminacao = comFicha.filter(i => !i.fluxo.slice(i.fluxo.indexOf(id) + 1).some(x => cat.etapasQueEliminam.includes(x)));
        if (!comFicha.length) { pcc = false; respostas = 'P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim, presumido: nenhuma ficha com modo de preparo mostra o que vem depois desta etapa; confirme.'; }
        else if (!semEliminacao.length) { pcc = false; respostas = 'P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim: uma etapa seguinte (cocção, reaquecimento ou higienização) elimina ou reduz o perigo.'; }
        else { pcc = true; respostas = `P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 não para ${semEliminacao.map(i => i.nome).join(', ')}: nenhuma etapa seguinte elimina o perigo.`; }
      } else { pcc = false; respostas = 'P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim: uma etapa seguinte elimina ou reduz o perigo.'; }

      const alergenicos = naEtapa.length ? naEtapa.flatMap(i => i.alergenicos) : todosAlergenicos;
      const rotulos = [...rotulosAlergenicos.filter(r => alergenicos.includes(r)), ...new Set(alergenicos.filter(r => !rotulosAlergenicos.includes(r)))];
      const perigos = e.perigos.map(p => ({ tipo: p.tipo, alergenico: p.alergenico === true,
        descricao: p.alergenico && rotulos.length ? `${p.descricao} Nesta unidade: ${rotulos.join(', ')}.` : p.descricao }));
      const limites = e.limites.filter(l => normaAplicavel(l.norma)).map(l => {
        const nn = cat.normas[l.norma];
        return { descricao: l.descricao, valor: l.valor, fonte: nn.citacao + l.fonte, url: nn.url, aPartirDe: nn.vigenteDe && dataIso < nn.vigenteDe ? dataBr(nn.vigenteDe) : null };
      });
      let noBopra;
      if (eqs.length) noBopra = `Medição de temperatura no Bopra: ${eqs.map(q => `${q.nome} (${q.faixa}${q.turnos ? `; ${q.turnos}` : ''})`).join('; ')}.`;
      else {
        if (e.equipamento && !usosAvisados.has(e.equipamento)) {
          usosAvisados.add(e.equipamento);
          const rotulo = cat.equipamentos.find(u => u.uso === e.equipamento).rotulo.toLowerCase();
          pendencia('SEM_EQUIPAMENTO_PARA_ETAPA', 'dado', `O plano tem «${e.nome}», mas nenhum equipamento de ${rotulo} está cadastrado. Cadastre-o em Temperaturas para a medição entrar na rotina.`, 'equipamento', null);
        }
        noBopra = e.noBopra;
      }
      if (pcc) n++;
      return { id, nome: e.nome, produtos: naEtapa.map(i => i.nome), equipamentos: eqs.map(q => q.nome), medidaDeControle: e.medidaDeControle, perigos, pcc,
        numero: pcc ? `PCC ${n}` : null, decisao: { respostas, porque: e.porque }, limites,
        monitoramento: { ...e.monitoramento, noBopra }, acaoCorretiva: e.acaoCorretiva, verificacao: e.verificacao, registro: e.registro, aConfirmar: e.aConfirmar };
    });

    const nomesDeFamilia = Object.fromEntries(cat.familias.map(f => [f.chave, f.nome]));
    const familias = cat.familias.map(f => {
      const membros = itens.filter(i => i.familia === f.chave);
      return membros.length ? { chave: f.chave, nome: f.nome, produtos: membros.map(i => i.nome), fluxo: ordenar(membros.flatMap(i => i.fluxo)) } : null;
    }).filter(Boolean);
    const produtos = itens.map(({ preparoConhecido, ...i }) => ({ ...i, familia: nomesDeFamilia[i.familia] }));
    const ordenadas = [...pendencias.filter(p => p.tipo === 'dado'), ...pendencias.filter(p => p.tipo === 'conferir')];
    const cvs5 = cat.normas.CVS5, cvs3 = cat.normas.CVS3;
    const normaSp = !sp || !cvs3?.vigenteDe ? null
      : dataIso < cvs3.vigenteDe ? `Portaria CVS 5/2013, até ${cvs5?.vigenteAte ? dataBr(cvs5.vigenteAte) : ''}; a CVS 3/2026 passa a valer em ${dataBr(cvs3.vigenteDe)}`
        : `Portaria CVS 3/2026, desde ${dataBr(cvs3.vigenteDe)}`;
    const canonico = `${cat.versao}|${un.id}|${uf || ''}|${etapas.map(e => `${e.id}${e.pcc ? '*' : ''}[${e.produtos.join(',')}]{${e.equipamentos.join(',')}}`).join(';')}|${ordenadas.map(p => `${p.codigo}:${p.alvoId ?? ''}`).join(';')}`;
    return {
      catalogo: cat.versao, unidade: { id: un.id, nome: un.nome, uf: un.uf ?? null, segmento: un.segmento ?? null }, data: dataIso, normaSp,
      produtos, familias, equipamentos, etapas, pendencias: ordenadas, avisos: cat.avisos, registrosGerais: cat.registrosGerais,
      revisao: cat.revisao, mesesDeValidade: cat.mesesDeValidade, fontes: cat.fontes, impressao: fnv1a(canonico)
    };
  }

  // Do snapshot do portal (api/src/server.js, portalData) ao formato do gerador.
  function entradaDoPortal(data, unitId) {
    const unit = (data.units || []).find(u => u.id === unitId);
    if (!unit) return null;
    const daUnidade = item => (item._unitId || item.unitId) === unitId;
    const todas = (data.fichas || []).filter(daUnidade);
    const substituidas = new Set(todas.map(f => f.replaces).filter(Boolean));
    const fichas = todas.filter(f => !substituidas.has(f._recordId || f.id)).map(f => ({
      id: f._recordId || f.id, nome: f.name,
      conservacao: f.production?.storage || null,
      validadeEmDias: Number.isFinite(Number(f.production?.shelfDays)) && f.production?.shelfDays != null ? Number(f.production.shelfDays) : null,
      passos: [...(f.production?.steps || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(s => ({ descricao: String(s.description || ''), critico: s.critical === true })),
      ingredientes: (f.ingredients || []).map(i => ({ nome: i.name, insumoId: i.insumoId || null })),
      ativa: f.archived !== true
    }));
    const insumos = (data.insumos || []).filter(daUnidade).map(i => ({ id: i._recordId || i.id, nome: i.name, alergenicos: i.allergens || [] }));
    const equipamentos = (data.equipment || []).filter(daUnidade).map(e => ({ id: e.id, nome: e.name, minimo: e.minimum ?? null, maximo: e.maximum ?? null, turnos: e.shifts || [], ativo: e.active !== false }));
    const produtos = (data.products || []).filter(daUnidade).map(p => ({
      id: p._recordId, nome: p.name, fichaId: p._fichaId || null, ativo: true,
      regras: Object.fromEntries(Object.entries(p._regras || {}).map(([c, r]) => [c, { quantidade: Number(r?.quantidade), unidade: r?.unidade || 'DIAS' }]))
    }));
    return { unidade: { id: unit.id, nome: unit.name, uf: unit.stateCode || null, segmento: unit.segment || null }, fichas, insumos, equipamentos, produtos };
  }

  // Prévia comercial (sem conta): uma cozinha de exemplo, para mostrar o plano.
  const EXEMPLO = {
    unidade: { id: 'exemplo', nome: 'Restaurante Sabor (exemplo)', uf: 'SP', segmento: 'restaurante' },
    fichas: [
      { id: 'f-arroz', nome: 'Arroz branco', conservacao: 'RESFRIADO', validadeEmDias: 3, passos: [{ descricao: 'Refogue o alho no óleo' }, { descricao: 'Cozinhe o arroz em fogo baixo' }, { descricao: 'Sirva quente no balcão térmico' }], ingredientes: [{ nome: 'Arroz', insumoId: 'i-arroz' }, { nome: 'Alho', insumoId: 'i-alho' }] },
      { id: 'f-frango', nome: 'Frango assado', conservacao: 'RESFRIADO', validadeEmDias: 3, passos: [{ descricao: 'Tempere o frango' }, { descricao: 'Asse até o centro atingir 75 °C', critico: true }, { descricao: 'Mantenha aquecido no balcão térmico' }], ingredientes: [{ nome: 'Frango', insumoId: 'i-frango' }] },
      { id: 'f-salada', nome: 'Salada verde', conservacao: 'RESFRIADO', validadeEmDias: 1, passos: [{ descricao: 'Higienize as folhas em solução clorada', critico: true }, { descricao: 'Sirva fria no balcão refrigerado' }], ingredientes: [{ nome: 'Alface', insumoId: 'i-alface' }, { nome: 'Tomate', insumoId: 'i-tomate' }] },
      { id: 'f-mousse', nome: 'Mousse de maracujá', conservacao: 'RESFRIADO', validadeEmDias: 2, passos: [{ descricao: 'Bata o leite condensado com o suco' }, { descricao: 'Sirva gelada' }], ingredientes: [{ nome: 'Leite condensado', insumoId: 'i-leite' }, { nome: 'Suco de maracujá', insumoId: 'i-suco' }] }
    ],
    insumos: [{ id: 'i-arroz', nome: 'Arroz' }, { id: 'i-alho', nome: 'Alho' }, { id: 'i-frango', nome: 'Frango' }, { id: 'i-alface', nome: 'Alface' }, { id: 'i-tomate', nome: 'Tomate' }, { id: 'i-leite', nome: 'Leite condensado', alergenicos: ['LEITE'] }, { id: 'i-suco', nome: 'Suco de maracujá' }],
    equipamentos: [
      { id: 'e-camara', nome: 'Câmara fria', minimo: 0, maximo: 5, turnos: ['MANHA', 'TARDE'] },
      { id: 'e-freezer', nome: 'Freezer', minimo: -22, maximo: -18, turnos: ['MANHA'] },
      { id: 'e-balcao-q', nome: 'Balcão térmico', minimo: 65, maximo: 90, turnos: ['MANHA', 'TARDE'] },
      { id: 'e-balcao-f', nome: 'Balcão refrigerado', minimo: 2, maximo: 8, turnos: ['MANHA', 'TARDE'] }
    ],
    produtos: []
  };

  // ── Área do portal ─────────────────────────────────────────────────────
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const maisMeses = (iso, meses) => { const [a, m, d] = iso.split('-').map(Number); const alvo = new Date(Date.UTC(a, m - 1 + meses, 1)); const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate(); alvo.setUTCDate(Math.min(d, ultimo)); return alvo.toISOString().slice(0, 10); };
  const slug = texto => normalizar(texto).replace(/ /g, '-').slice(0, 60) || 'unidade';
  const TIPOS = { biologico: 'Biológico', quimico: 'Químico', fisico: 'Físico' };
  const tipoDoPerigo = p => p.alergenico ? 'Químico (alergênico)' : TIPOS[p.tipo] || p.tipo;

  function create({ api, getAccount, getData, getUnits, getActiveUnitId, getOrganization, paraRelatorio, saveChange, dialog, toast, onChanged }) {
    let catalogo = null, carregando = false, falha = '', unidadeEscolhida = null, ocupado = false;
    const demo = () => !getAccount();

    async function carregar() {
      if (catalogo || carregando) return;
      carregando = true;
      try {
        const resposta = await fetch(new URL(ARQUIVO, BASE).href, { credentials: 'same-origin' });
        if (!resposta.ok) throw new Error('catálogo indisponível');
        catalogo = JSON.parse(await resposta.text());
        falha = '';
      } catch { falha = 'Não foi possível carregar o catálogo do plano APPCC.'; }
      finally { carregando = false; onChanged(); }
    }

    function unidades() { return demo() ? [{ id: EXEMPLO.unidade.id, name: EXEMPLO.unidade.nome }] : (getUnits() || []).filter(u => u.id); }
    function unidadeAtual() {
      const lista = unidades();
      const ativa = getActiveUnitId?.();
      if (ativa && ativa !== 'all' && lista.some(u => u.id === ativa)) unidadeEscolhida = ativa;
      if (!lista.some(u => u.id === unidadeEscolhida)) unidadeEscolhida = lista[0]?.id || null;
      return lista.find(u => u.id === unidadeEscolhida) || null;
    }
    function planoAtual() {
      const unidade = unidadeAtual();
      if (!catalogo || !unidade) return null;
      const entrada = demo() ? EXEMPLO : entradaDoPortal(getData(), unidade.id);
      return entrada ? gerar(catalogo, entrada, hojeIso()) : null;
    }
    // Último plano validado da unidade: o documento mais recente que não foi substituído.
    function validado(unidadeId) {
      if (demo()) return null;
      const docs = (getData().documents || []).filter(d => d._unitId === unidadeId && d.kind === 'OUTRO' && String(d.name).startsWith(PREFIXO_DOC) && d.validity !== 'Versão anterior');
      return docs.sort((a, b) => (b.documentVersion || 0) - (a.documentVersion || 0))[0] || null;
    }
    function podeValidar(unidadeId) {
      const conta = getAccount();
      return Boolean(conta?.canManageUnits && conta.writeModules?.documentos && conta.writeUnitsByModule?.documentos?.includes(unidadeId));
    }

    function linkDaPendencia(p) {
      const conta = getAccount();
      if (demo()) return '';
      if (p.alvoTipo === 'equipamento' && p.alvoId && conta?.canManageUnits) return `<button class="button button-secondary button-small" type="button" data-action="edit-equipment:${esc(p.alvoId)}">Editar equipamento</button>`;
      if (p.alvoTipo === 'equipamento') return '<button class="button button-secondary button-small" type="button" data-view="temperatures">Abrir Temperaturas</button>';
      if (p.alvoTipo === 'unidade' && p.alvoId && conta?.canManageUnits) return `<button class="button button-secondary button-small" type="button" data-action="edit-unit:${esc(p.alvoId)}">Editar unidade</button>`;
      if (p.alvoTipo === 'ficha' && p.alvoId && conta?.writeModules?.fichas) {
        const ficha = (getData().fichas || []).find(f => (f._recordId || f.id) === p.alvoId);
        if (ficha?.recipe && !ficha.archived) return `<button class="button button-secondary button-small" type="button" data-action="revise-ficha:${esc(ficha.id)}">Criar nova versão da ficha</button>`;
      }
      return '<button class="button button-secondary button-small" type="button" data-view="products">Abrir Fichas técnicas</button>';
    }

    function celulaLimites(limites) {
      if (!limites.length) return '<p>Sem limite numérico na norma: a RT define.</p>';
      return `<ul class="appcc-list">${limites.map(l => `<li><b>${esc(l.valor)}</b> · ${esc(l.descricao)} <small>${esc(l.fonte)}${l.aPartirDe ? ` · a partir de ${esc(l.aPartirDe)}` : ''}</small></li>`).join('')}</ul>`;
    }

    function render() {
      if (!catalogo && !falha) void carregar();
      const unidade = catalogo ? unidadeAtual() : null;
      const plano = catalogo ? planoAtual() : null;
      const validacao = unidade ? validado(unidade.id) : null;
      const gestao = !demo() && unidade && podeValidar(unidade.id);
      const acoes = plano ? `<button class="button button-secondary button-small" type="button" data-appcc-pdf ${ocupado ? 'disabled' : ''}>Baixar PDF</button>${gestao ? `<button class="button button-primary button-small" type="button" data-appcc-validar ${ocupado ? 'disabled' : ''}>Validar e assinar</button>` : ''}` : '';
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">SEGURANÇA ALIMENTAR</span><h1 tabindex="-1">Plano APPCC</h1><p>Montado a partir das fichas técnicas, dos equipamentos e dos produtos da unidade. A responsável técnica confere no local, valida e assina.</p></div><div class="page-header-actions">${acoes}</div></header>`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-appcc-retry>Tentar de novo</button></div>`;
      if (!catalogo) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando o catálogo do plano…</p></section>`;
      if (!unidade || !plano) return `${cabecalho}<p class="empty-state"><b>Nenhuma unidade disponível</b>Cadastre uma unidade para montar o plano APPCC.</p>`;

      const lista = unidades();
      const seletor = !demo() && lista.length > 1 ? `<label class="field-label appcc-unit">Unidade do plano<select data-appcc-unidade>${lista.map(u => `<option value="${esc(u.id)}" ${u.id === unidade.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : '';
      const marca = validacao?.fileName?.match(/-([0-9a-f]{8})\.pdf$/)?.[1] || null;
      let situacao;
      if (demo()) situacao = '<div class="callout appcc-status" role="status"><b>Prévia com dados de exemplo.</b> Na conta, o plano sai das fichas, dos equipamentos e dos produtos de cada unidade, e a validação fica guardada em Documentos e POPs.</div>';
      else if (validacao && validacao.hasFile) situacao = `<div class="callout appcc-status appcc-status-ok" role="status"><b>Validado em ${esc(dataBr(validacao.issued))}</b> · versão ${esc(validacao.documentVersion)} · ${validacao.review ? `vale até ${esc(dataBr(validacao.review))}` : 'sem vencimento'}. O PDF assinado está em Documentos e POPs. <button class="button button-secondary button-small" type="button" data-view="documents">Abrir Documentos</button>${marca && marca !== plano.impressao ? '<p class="appcc-changed"><b>O cadastro mudou depois da validação.</b> Confira o plano abaixo e valide de novo.</p>' : ''}</div>`;
      else if (validacao) situacao = `<div class="callout appcc-status" role="alert"><b>Validação sem o PDF.</b> O documento foi criado, mas o arquivo assinado não chegou. ${gestao ? 'Valide de novo para gerar e enviar o PDF.' : 'Peça à responsável técnica para validar de novo.'}</div>`;
      else situacao = '<div class="callout appcc-status appcc-status-pending" role="status"><b>Pendente de validação.</b> Este plano é uma proposta: só vale depois de conferido no local e assinado pela responsável técnica.</div>';

      const dados = plano.pendencias.filter(p => p.tipo === 'dado'), conferir = plano.pendencias.filter(p => p.tipo === 'conferir');
      const pccs = plano.etapas.filter(e => e.pcc).length;
      const plural = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;
      const resumo = `<p class="appcc-summary">${esc(unidade.name)}${plano.unidade.uf ? ` · ${esc(plano.unidade.uf)}` : ''}: ${plural(plano.etapas.length, 'etapa', 'etapas')}, ${plural(pccs, 'ponto crítico de controle', 'pontos críticos de controle')} e ${plural(plano.produtos.length, 'preparação ou produto', 'preparações e produtos')}.${plano.normaSp ? ` Norma de SP aplicada: ${esc(plano.normaSp)}.` : ''}</p>`;
      const linhaPendencia = p => `<li class="appcc-issue"><p>${esc(p.texto)}</p>${linkDaPendencia(p)}</li>`;
      const pendencias = plano.pendencias.length ? `<section class="card card-pad appcc-section" aria-labelledby="appcc-pendencias"><h2 id="appcc-pendencias">O que falta para o plano ficar completo</h2>
        ${dados.length ? `<h3>Falta no cadastro</h3><ul class="appcc-issues">${dados.map(linhaPendencia).join('')}</ul>` : ''}
        ${conferir.length ? `<h3>Para a responsável técnica conferir</h3><ul class="appcc-issues">${conferir.map(linhaPendencia).join('')}</ul>` : ''}</section>` : '';

      const nomeDaEtapa = id => { const e = plano.etapas.find(x => x.id === id); return e ? `${e.nome}${e.pcc ? ` (${e.numero})` : ''}` : id; };
      const fluxos = plano.familias.length ? `<section class="card card-pad appcc-section" aria-labelledby="appcc-fluxos"><h2 id="appcc-fluxos">Fluxos por família de preparação</h2>
        ${plano.familias.map(f => `<div class="appcc-family"><h3>${esc(f.nome)}</h3><p>${esc(f.produtos.join(', '))}</p><ol class="appcc-flow">${f.fluxo.map(id => `<li${plano.etapas.find(x => x.id === id)?.pcc ? ' class="appcc-flow-pcc"' : ''}>${esc(nomeDaEtapa(id))}</li>`).join('')}</ol></div>`).join('')}
        <details class="appcc-details"><summary>Como cada fluxo foi deduzido</summary><ul class="appcc-list">${plano.produtos.map(p => `<li><b>${esc(p.nome)}</b>${p.alergenicos.length ? ` · alergênicos: ${esc(p.alergenicos.join(', '))}` : ''}<br><small>${esc(p.fatos.join(' '))}</small></li>`).join('')}</ul></details></section>` : '';

      const linhas = plano.etapas.map(e => `<tr${e.pcc ? ' class="appcc-row-pcc"' : ''}>
          <th scope="row" data-label="Etapa"><b>${esc(e.nome)}</b><small>${e.produtos.length ? esc(e.produtos.join(', ')) : 'Comum à cozinha'}</small></th>
          <td data-label="Perigos"><ul class="appcc-list">${e.perigos.map(p => `<li><b>${esc(tipoDoPerigo(p))}:</b> ${esc(p.descricao)}</li>`).join('')}</ul></td>
          <td data-label="Medida de controle">${esc(e.medidaDeControle)}</td>
          <td data-label="PCC?"><b class="appcc-class">${e.pcc ? `Sim · ${esc(e.numero)}` : 'Não · PC'}</b><small>${esc(e.decisao.respostas)}</small><small>${esc(e.decisao.porque)}</small></td>
          <td data-label="Limite crítico">${celulaLimites(e.limites)}</td>
          <td data-label="Monitoramento"><p><b>O quê:</b> ${esc(e.monitoramento.oque)}</p><p><b>Como:</b> ${esc(e.monitoramento.como)}</p><p><b>Frequência:</b> ${esc(e.monitoramento.frequencia)}</p><p><b>Quem:</b> ${esc(e.monitoramento.responsavel)}</p><p><b>No Bopra:</b> ${esc(e.monitoramento.noBopra)}</p></td>
          <td data-label="Ação corretiva">${esc(e.acaoCorretiva)}</td>
          <td data-label="Registro">${esc(e.registro)}<small><b>Verificação:</b> ${esc(e.verificacao)}</small>${e.aConfirmar.length ? `<small><b>A conferir:</b> ${esc(e.aConfirmar.join(' '))}</small>` : ''}</td>
        </tr>`).join('');
      const tabela = `<section class="card card-pad appcc-section" aria-labelledby="appcc-etapas"><h2 id="appcc-etapas">Etapas, perigos e controles</h2>
        <div class="table-wrap appcc-table-wrap"><table class="appcc-table"><caption class="sr-only">Plano APPCC de ${esc(unidade.name)}, uma linha por etapa</caption><thead><tr><th scope="col">Etapa</th><th scope="col">Perigos</th><th scope="col">Medida de controle</th><th scope="col">PCC?</th><th scope="col">Limite crítico</th><th scope="col">Monitoramento</th><th scope="col">Ação corretiva</th><th scope="col">Registro</th></tr></thead><tbody>${linhas}</tbody></table></div></section>`;

      const equipamentos = `<section class="card card-pad appcc-section" aria-labelledby="appcc-equip"><h2 id="appcc-equip">Equipamentos considerados</h2>${plano.equipamentos.length ? `<ul class="appcc-list">${plano.equipamentos.map(q => `<li><b>${esc(q.nome)}</b> · ${esc(q.faixa)} · ${esc(q.usoRotulo || 'uso não identificado')}${q.turnos ? ` · medição de ${esc(q.turnos)}` : ''}</li>`).join('')}</ul>` : '<p>Nenhum equipamento ativo nesta unidade.</p>'}</section>`;
      const avisos = `<section class="card card-pad appcc-section" aria-labelledby="appcc-avisos"><h2 id="appcc-avisos">Registros, revisão e fontes</h2><p>${esc(plano.registrosGerais)}</p><p>${esc(plano.revisao)}</p>
        <details class="appcc-details"><summary>Avisos sobre o plano</summary><ul class="appcc-list">${plano.avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul></details>
        <details class="appcc-details"><summary>Fontes</summary><ul class="appcc-list">${plano.fontes.map(f => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.rotulo)}</a></li>`).join('')}</ul></details></section>`;
      return `${cabecalho}${seletor}${situacao}${resumo}${pendencias}${fluxos}${tabela}${equipamentos}${avisos}`;
    }

    // ── PDF ──────────────────────────────────────────────────────────────
    function documentoDoPlano(plano, assinatura) {
      const conta = getAccount();
      const juntar = lista => lista.filter(Boolean).join(' · ');
      const secoes = [];
      const pccs = plano.etapas.filter(e => e.pcc);
      secoes.push({ titulo: 'Pontos críticos de controle', nota: 'Resumo do plano: cada PCC com o limite crítico, o monitoramento e a ação corretiva.',
        colunas: [{ titulo: 'PCC', largura: 0.6 }, { titulo: 'Etapa', largura: 1.1 }, { titulo: 'Perigo', largura: 1.6 }, { titulo: 'Limite crítico', largura: 1.8 }, { titulo: 'Monitoramento', largura: 1.6 }, { titulo: 'Ação corretiva', largura: 1.6 }],
        linhas: pccs.map(e => [e.numero, e.nome, e.perigos.find(p => p.tipo === 'biologico')?.descricao || e.perigos[0]?.descricao || '', e.limites.map(l => `${l.valor} (${l.fonte}${l.aPartirDe ? `, a partir de ${l.aPartirDe}` : ''})`).join('; '), `${e.monitoramento.oque} ${e.monitoramento.frequencia}`, e.acaoCorretiva]),
        vazio: 'Nenhum PCC nas etapas deste plano.' });
      secoes.push({ titulo: 'Fluxos por família de preparação', colunas: [{ titulo: 'Família', largura: 1 }, { titulo: 'Preparações', largura: 1.4 }, { titulo: 'Fluxo', largura: 2.6 }],
        linhas: plano.familias.map(f => [f.nome, f.produtos.join(', '), f.fluxo.map(id => { const e = plano.etapas.find(x => x.id === id); return e ? `${e.nome}${e.pcc ? ` (${e.numero})` : ''}` : id; }).join(' -> ')]),
        vazio: 'Nenhuma preparação cadastrada: o plano traz só as etapas comuns à cozinha.' });
      secoes.push({ titulo: 'Preparações e produtos', colunas: [{ titulo: 'Preparação', largura: 1.1 }, { titulo: 'Serviço', largura: 0.6 }, { titulo: 'Alergênicos', largura: 0.9 }, { titulo: 'Como o fluxo foi deduzido', largura: 2.6 }],
        linhas: plano.produtos.map(p => [p.nome, p.servico || '-', p.alergenicos.join(', ') || 'nenhum cadastrado', [...p.fatos, ...(p.passosCriticos.length ? [`Passos críticos da ficha: ${p.passosCriticos.join('; ')}.`] : [])].join(' ')]),
        vazio: 'Nenhuma preparação ou produto ativo.' });
      for (const e of plano.etapas) {
        secoes.push({ titulo: `${e.pcc ? e.numero : 'PC'} · ${e.nome}`, nota: e.produtos.length ? `Preparações: ${e.produtos.join(', ')}.` : 'Etapa comum à cozinha.',
          colunas: [{ titulo: 'Item', largura: 1 }, { titulo: 'Conteúdo', largura: 4 }],
          linhas: [
            ['Perigos', e.perigos.map(p => `${tipoDoPerigo(p)}: ${p.descricao}`).join(' | ')],
            ['Medida de controle', e.medidaDeControle],
            ['Classificação', `${e.pcc ? `PCC (${e.numero})` : 'PC'}. ${e.decisao.respostas} ${e.decisao.porque}`],
            ['Limite crítico', e.limites.map(l => `${l.valor}: ${l.descricao} (${l.fonte}${l.aPartirDe ? `, a partir de ${l.aPartirDe}` : ''})`).join(' | ') || 'Sem limite numérico na norma: a RT define.'],
            ['Monitoramento', `O quê: ${e.monitoramento.oque} Como: ${e.monitoramento.como} Frequência: ${e.monitoramento.frequencia} Quem: ${e.monitoramento.responsavel} No Bopra: ${e.monitoramento.noBopra}`],
            ['Ação corretiva', e.acaoCorretiva],
            ['Verificação', e.verificacao],
            ['Registro', e.registro],
            ...(e.aConfirmar.length ? [['A conferir', e.aConfirmar.join(' ')]] : [])
          ] });
      }
      secoes.push({ titulo: 'Pendências do cadastro', colunas: [{ titulo: 'Tipo', largura: 1 }, { titulo: 'O que falta', largura: 4 }],
        linhas: plano.pendencias.map(p => [p.tipo === 'dado' ? 'Falta no cadastro' : 'RT confere', p.texto]), vazio: 'Nenhuma pendência no cadastro.' });
      secoes.push({ titulo: 'Equipamentos considerados', colunas: [{ titulo: 'Equipamento', largura: 1.4 }, { titulo: 'Faixa', largura: 1 }, { titulo: 'Uso', largura: 1.2 }, { titulo: 'Medição', largura: 1.2 }],
        linhas: plano.equipamentos.map(q => [q.nome, q.faixa, q.usoRotulo || 'não identificado', q.turnos || '-']), vazio: 'Nenhum equipamento ativo.' });
      secoes.push({ titulo: 'Registros, revisão e avisos', colunas: [{ titulo: 'Texto', largura: 1 }], linhas: [[plano.registrosGerais], [plano.revisao], ...plano.avisos.map(a => [a])] });
      secoes.push({ titulo: 'Fontes', colunas: [{ titulo: 'Fonte', largura: 2 }, { titulo: 'Endereço', largura: 2 }], linhas: plano.fontes.map(f => [f.rotulo, f.url]) });
      const pendente = !assinatura;
      secoes.push({ titulo: 'Validação da responsável técnica', nota: 'Declaro que conferi no local o fluxograma, os perigos, os pontos críticos, os limites e as ações corretivas deste plano.',
        colunas: [{ titulo: 'Campo', largura: 1 }, { titulo: 'Valor', largura: 3 }], colunaDestaque: 1,
        linhas: [
          { celulas: ['Situação', pendente ? 'Pendente de validação' : 'Validado'], destaque: pendente },
          ['Responsável técnica', assinatura?.nome || ''],
          ['Registro profissional', assinatura?.registro || ''],
          ['Data', assinatura ? dataBr(assinatura.data) : ''],
          ['Válido até', assinatura ? dataBr(assinatura.validoAte) : ''],
          ['Assinatura', '______________________________________']
        ] });
      return {
        tipo: 'plano APPCC', titulo: `${PREFIXO_DOC} · ${plano.unidade.nome}`, subtitulo: `Plano APPCC de ${plano.unidade.nome}`,
        organizacao: getOrganization?.() || '',
        cabecalho: [['Unidade', juntar([plano.unidade.nome, plano.unidade.uf])], ['Data do plano', dataBr(plano.data)],
          ['Situação', pendente ? 'Pendente de validação' : `Validado por ${assinatura.nome} em ${dataBr(assinatura.data)}`],
          ...(plano.normaSp ? [['Norma de SP', plano.normaSp]] : []), ['Conferência do conteúdo', plano.impressao]],
        secoes, emitidoEm: new Date().toLocaleString('pt-BR'), emitidoPor: conta?.name || ''
      };
    }

    async function pdfDoPlano(plano, assinatura) {
      if (!window.BopraRelatorios) throw new Error('Gerador de PDF indisponível. Recarregue a página.');
      const extra = await paraRelatorio().catch(() => ({}));
      return window.BopraRelatorios.gerarPdf({ ...documentoDoPlano(plano, assinatura), ...extra });
    }

    async function baixar() {
      const plano = planoAtual();
      if (!plano || ocupado) return;
      ocupado = true; onChanged();
      try {
        toast('Gerando o PDF…');
        const bytes = await pdfDoPlano(plano, null);
        const nome = `plano-appcc-${slug(plano.unidade.nome)}-${plano.data}.pdf`;
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        const a = document.createElement('a'); a.href = url; a.download = nome; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        toast(`PDF pronto: ${nome}`);
      } catch (error) { toast(error.message || 'Não foi possível gerar o PDF.', 'error'); }
      finally { ocupado = false; onChanged(); }
    }

    function abrirValidacao() {
      const plano = planoAtual();
      if (!plano || !podeValidar(plano.unidade.id)) return;
      const conta = getAccount(), hoje = hojeIso();
      const campo = (rotulo, nome, tipo, valor, extra = '') => `<label class="field-label"><span>${esc(rotulo)}</span><input name="${nome}" type="${tipo}" value="${esc(valor)}" ${extra}></label>`;
      dialog.innerHTML = `<div class="dialog-head"><div><span>PLANO APPCC</span><h2 id="dialog-title">Validar e assinar o plano</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div>
        <form class="dialog-form" data-appcc-form novalidate>
          <p>${esc(plano.unidade.nome)} · ${plano.etapas.filter(e => e.pcc).length} PCC · plano de ${esc(dataBr(plano.data))}</p>
          ${plano.pendencias.length ? `<p class="callout" role="status">${plano.pendencias.length} ${plano.pendencias.length === 1 ? 'pendência continua' : 'pendências continuam'} no plano e ${plano.pendencias.length === 1 ? 'sai' : 'saem'} no PDF.</p>` : ''}
          ${campo('Responsável técnica', 'nome', 'text', conta?.name || '', 'required minlength="3" maxlength="120" autocomplete="name"')}
          ${campo('Registro profissional', 'registro', 'text', '', 'required minlength="3" maxlength="60" placeholder="Ex.: CRN-3 12345" autocomplete="off"')}
          <div class="grid-two">${campo('Data da validação', 'data', 'date', hoje, `required max="${hoje}"`)}${campo('Válido até', 'validoAte', 'date', maisMeses(hoje, plano.mesesDeValidade), `required min="${hoje}"`)}</div>
          <label class="appcc-confirm"><input type="checkbox" name="conferido" required> Conferi no local o fluxograma, os perigos, os pontos críticos, os limites e as ações corretivas.</label>
          <p class="login-error" role="alert" data-appcc-erro hidden></p>
          <p class="dialog-hint">O PDF assinado vira um documento da unidade em Documentos e POPs, com o vencimento escolhido. Uma nova validação cria a versão seguinte e mantém a anterior.</p>
          <div class="dialog-actions"><button class="button button-secondary button-small" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary button-small" type="submit">Validar e guardar</button></div>
        </form>`;
      dialog.showModal();
      const form = dialog.querySelector('[data-appcc-form]');
      const erro = form.querySelector('[data-appcc-erro]');
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const botao = form.querySelector('[type=submit]');
        if (botao.disabled) return;
        const v = Object.fromEntries(['nome', 'registro', 'data', 'validoAte'].map(k => [k, String(form.elements[k].value || '').trim()]));
        const dataValida = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
        const problema = v.nome.length < 3 ? 'Informe o nome da responsável técnica.'
          : v.registro.length < 3 ? 'Informe o registro profissional (ex.: CRN-3 12345).'
            : !dataValida(v.data) || v.data > hojeIso() ? 'A data da validação não pode ser futura.'
              : !dataValida(v.validoAte) || v.validoAte < v.data ? 'O vencimento não pode ser anterior à validação.'
                : !form.elements.conferido.checked ? 'Confirme que conferiu o plano no local.' : '';
        if (problema) { erro.textContent = problema; erro.hidden = false; return; }
        erro.hidden = true; botao.disabled = true; botao.textContent = 'Guardando…';
        try { await validar(plano, v); dialog.close(); }
        catch (error) { erro.textContent = error.message || 'Não foi possível validar o plano.'; erro.hidden = false; botao.disabled = false; botao.textContent = 'Validar e guardar'; }
      });
    }

    // Documento novo (ou versão seguinte) → PDF assinado → anexo. Se o envio do
    // arquivo falhar, o documento fica sem PDF e a área pede nova validação.
    async function validar(plano, assinatura) {
      const anterior = validado(plano.unidade.id);
      const id = globalThis.crypto?.randomUUID?.();
      if (!id) throw new Error('Este navegador precisa de conexão segura para validar o plano.');
      const versao = (anterior?.documentVersion || 0) + 1;
      await saveChange({ entity: 'documento', recordId: id, body: { id, unidadeId: plano.unidade.id, titulo: `${PREFIXO_DOC} · ${plano.unidade.nome}`.slice(0, 160), tipo: 'OUTRO', versao,
        emitidoEmIso: assinatura.data, venceEmIso: assinatura.validoAte, substituiVersao: anterior?._recordId || null }, success: 'Plano registrado em Documentos. Enviando o PDF assinado…' });
      const bytes = await pdfDoPlano(plano, assinatura);
      const nome = `plano-appcc-${slug(plano.unidade.nome)}-${assinatura.data}-${plano.impressao}.pdf`;
      let enviado;
      try { enviado = await api.uploadDocument(id, new File([bytes], nome, { type: 'application/pdf' })); }
      catch (error) { throw new Error(`O plano foi registrado em Documentos, mas o PDF não foi enviado (${error.message || 'falha no envio'}). Valide de novo para tentar outra vez.`); }
      const doc = (getData().documents || []).find(d => d._recordId === id);
      if (!doc) throw new Error('O documento foi criado, mas a lista não atualizou. Recarregue a página e valide de novo para anexar o PDF.');
      await saveChange({ entity: 'documento', recordId: id, type: 'atualizacao', version: doc._version, body: { unidadeId: plano.unidade.id, arquivoCaminho: enviado.caminho, arquivoNome: enviado.nome },
        success: 'Plano APPCC validado. O PDF assinado está em Documentos e POPs.' });
    }

    function bind(root) {
      root.querySelector('[data-appcc-retry]')?.addEventListener('click', () => { falha = ''; onChanged(); });
      root.querySelector('[data-appcc-unidade]')?.addEventListener('change', event => { unidadeEscolhida = event.target.value; onChanged(); });
      root.querySelector('[data-appcc-pdf]')?.addEventListener('click', () => void baixar());
      root.querySelector('[data-appcc-validar]')?.addEventListener('click', abrirValidacao);
    }

    return { render, bind };
  }

  // Fora do navegador (api/test/appcc.test.js) só o gerador é usado.
  const BASE = (typeof document !== 'undefined' && document.currentScript?.src) || (typeof location !== 'undefined' ? location.href : '');
  Object.defineProperty(window, 'BopraAppcc', { value: Object.freeze({ create, gerar, entradaDoPortal, normalizar, casa, fnv1a }), writable: false, configurable: false });
})();
