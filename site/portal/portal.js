(() => {
  const demoOnly = window.BopraDeployment?.demoOnly === true;
  const recoveryParameters=new URLSearchParams(location.hash.slice(1));
  let recoveryToken=recoveryParameters.get('recovery_token')||'';
  const hasRecoveryLink=recoveryParameters.has('recovery_token');
  if(hasRecoveryLink)history.replaceState(null,'',location.pathname+location.search);
  // Link de recuperação colado na aba do portal já aberta: só o # muda; recarrega para abrir "Definir nova senha".
  window.addEventListener('hashchange',()=>{if(/(^|[#&])recovery_token=/.test(location.hash))location.reload();});
  const STORAGE_KEY = 'saniflow-portal-preview-v1';
  const SESSION_KEY = 'saniflow-demo-access';
  const api = window.SaniflowPortalApi;
  // A demonstração não tem botão na entrada do portal: o site abre
  // portal/index.html?demo=1, e o build da avaliação (demoOnly) entra direto.
  // A entrada do portal é só e-mail e senha.
  const demoRequested=new URLSearchParams(location.search).get('demo')==='1';
  // Entrada em português ou espanhol: ?lang=es, a última escolha ou o idioma
  // do navegador. Depois de entrar vale o idioma da conta (i18n.js); quem
  // troca o idioma aqui, na entrada, leva essa escolha para a conta.
  // Site público: em produção o portal fica em app.DOMINIO e o site em DOMINIO
  // (deployment.js, com o domínio trocado por ferramentas/publicar-site.mjs).
  // No localhost, no build da avaliação e na demonstração servida pelo próprio
  // site, tudo está na mesma origem e o caminho relativo vale.
  const SITE=(()=>{try{const url=new URL(window.BopraDeployment?.site||'');if(url.protocol==='https:'&&!url.hostname.endsWith('.example')&&url.origin!==location.origin)return `${url.origin}/`;}catch{}return '../';})();
  // Links do HTML para fora do portal (termos, contato, guias...) vão ao site; os assets ficam.
  document.querySelectorAll('a[href^="../"]').forEach(link=>{const path=link.getAttribute('href').slice(3);if(!/^(portal|brand|alergenos|redefinir-senha)\//.test(path))link.setAttribute('href',SITE+path);});
  const ENTRADA={
    pt:{painel:'Sobre o Bopra',voltarLogo:'Bopra, voltar ao site',site:`${SITE}index.html`,idioma:'Idioma',
      titulo:'Da visita à evidência. Da produção ao controle.',
      apoioPainel:'Uma operação conectada por unidade, com registros de campo, ações, documentos e identificação da produção.',
      item1:'<b>Visitas e rotinas</b> Checklists, evidências e histórico.',
      item2:'<b>Gestão da qualidade</b> Não conformidades e ações até o desfecho.',
      item3:'<b>Identificação</b> Produtos, lotes e validades no mesmo contexto.',
      acesse:'Acesse sua operação',apoio:'Entre com o e-mail e a senha cadastrados pela sua organização.',
      email:'E-mail',emailExemplo:'voce@empresa.com.br',senha:'Senha',esqueci:'Esqueci minha senha',senhaExemplo:'Sua senha',
      mostrar:'Mostrar',ocultar:'Ocultar',entrar:'Entrar na minha conta',conectando:'Conectando…',
      nota:`Ainda não tem acesso? <a href="${SITE}index.html#contato">Solicite uma avaliação de 14 dias</a>, sem cartão.`,
      termos:`Ao entrar, você concorda com os <a href="${SITE}termos.html">Termos de Uso</a> e a <a href="${SITE}privacidade.html">Política de Privacidade</a>.`,
      voltar:'Voltar ao site',sessao:'Sessão protegida'},
    es:{painel:'Sobre Bopra',voltarLogo:'Bopra, volver al sitio',site:`${SITE}es/index.html`,idioma:'Idioma',
      titulo:'De la visita a la evidencia. De la producción al control.',
      apoioPainel:'Una operación conectada por unidad, con registros de campo, acciones, documentos e identificación de la producción.',
      item1:'<b>Visitas y rutinas</b> Checklists, evidencias e historial.',
      item2:'<b>Gestión de la calidad</b> No conformidades y acciones hasta el cierre.',
      item3:'<b>Identificación</b> Productos, lotes y vencimientos en el mismo contexto.',
      acesse:'Accede a tu operación',apoio:'Ingresa con el correo y la contraseña registrados por tu organización.',
      email:'Correo electrónico',emailExemplo:'tu@empresa.com',senha:'Contraseña',esqueci:'¿Olvidaste tu contraseña?',senhaExemplo:'Tu contraseña',
      mostrar:'Mostrar',ocultar:'Ocultar',entrar:'Ingresar a mi cuenta',conectando:'Conectando…',
      nota:`¿Aún no tienes acceso? <a href="${SITE}es/index.html#contato">Solicita una evaluación de 14 días</a>, sin tarjeta.`,
      termos:`Al ingresar, aceptas los <a href="${SITE}es/terminos.html">Términos de uso</a> y la <a href="${SITE}es/privacidad.html">Política de privacidad</a>.`,
      voltar:'Volver al sitio',sessao:'Sesión protegida'}
  };
  let idiomaEntrada='pt';
  const textoEntrada=chave=>ENTRADA[idiomaEntrada][chave];
  function aplicarIdiomaEntrada(idioma){
    idiomaEntrada=ENTRADA[idioma]?idioma:'pt';
    const raiz=document.getElementById('login-screen');if(!raiz)return;
    raiz.lang=idiomaEntrada==='es'?'es':'pt-BR';
    raiz.querySelectorAll('[data-i18n]').forEach(el=>{el.textContent=textoEntrada(el.dataset.i18n);});
    raiz.querySelectorAll('[data-i18n-html]').forEach(el=>{el.innerHTML=textoEntrada(el.dataset.i18nHtml);});
    raiz.querySelectorAll('[data-i18n-placeholder]').forEach(el=>{el.placeholder=textoEntrada(el.dataset.i18nPlaceholder);});
    raiz.querySelectorAll('[data-i18n-aria]').forEach(el=>{el.setAttribute('aria-label',textoEntrada(el.dataset.i18nAria));});
    raiz.querySelectorAll('[data-i18n-link]').forEach(el=>{el.setAttribute('href',textoEntrada(el.dataset.i18nLink));});
    raiz.querySelectorAll('[data-entrada-idioma]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.entradaIdioma===idiomaEntrada)));
    const mostrar=raiz.querySelector('[data-entrada-mostrar]');
    if(mostrar)mostrar.textContent=textoEntrada(document.getElementById('login-password').type==='password'?'mostrar':'ocultar');
  }
  {
    let salvo=null;try{salvo=localStorage.getItem('bopra-idioma');}catch{}
    const pedido=new URLSearchParams(location.search).get('lang');
    aplicarIdiomaEntrada(pedido||salvo||((navigator.language||'').toLowerCase().startsWith('es')?'es':'pt'));
  }
  document.querySelectorAll('[data-entrada-idioma]').forEach(botao=>botao.addEventListener('click',()=>{
    aplicarIdiomaEntrada(botao.dataset.entradaIdioma);
    try{localStorage.setItem('bopra-idioma',idiomaEntrada);}catch{}
    try{sessionStorage.setItem('bopra-idioma-escolhido',idiomaEntrada);}catch{}
    window.BopraI18n?.definir(idiomaEntrada);
  }));
  // Mostrar e esconder a senha: digitar no celular, de luva, erra.
  document.querySelector('[data-entrada-mostrar]')?.addEventListener('click',event=>{
    const botao=event.currentTarget,campo=document.getElementById('login-password'),mostrar=campo.type==='password';
    campo.type=mostrar?'text':'password';botao.textContent=textoEntrada(mostrar?'ocultar':'mostrar');botao.setAttribute('aria-pressed',String(mostrar));campo.focus();
  });
  // `today` e `isoToday` acompanham o relógio: refreshToday() os atualiza a cada tela e ação, e na virada do dia.
  let today = new Date();
  const toLocalIso = value => `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
  const plusDays = (value, days) => { const result=new Date(value);result.setDate(result.getDate()+days);return toLocalIso(result); };
  let isoToday = toLocalIso(today);
  // Datas no idioma da tela (i18n.js): o formato é criado de novo a cada troca.
  const i18n=window.BopraI18n;
  const formatoDeData=opcoes=>{let locale='',formato=null;return {format:d=>{const atual=i18n?.locale()||'pt-BR';if(atual!==locale){locale=atual;formato=new Intl.DateTimeFormat(atual,opcoes);}return formato.format(d);}};};
  const brDate = formatoDeData({ day: '2-digit', month: 'short' });
  const fullDate = formatoDeData({ weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const formatDate = value => {
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '—';
    const date=new Date(`${value}T12:00:00`);
    return Number.isNaN(date.getTime())?'—':brDate.format(date);
  };
  // Um formato só para as leituras: toLocaleString cria um Intl.NumberFormat a cada chamada, e a Visão geral formata milhares.
  const umaCasa=new Intl.NumberFormat('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});
  const formatMoney = value => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value);
  const uuid = () => `SF-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
  // A demonstração nunca envelhece: as datas são contadas a partir de hoje, e o
  // código do lote sai do dia de preparo no mesmo formato dos lotes novos (L-DDMM-NN).
  const diaDaDemo = deslocamento => plusDays(today, deslocamento);
  const codigoDaDemo = (deslocamento, sequencial) => { const iso=diaDaDemo(deslocamento);return `L-${iso.slice(8,10)}${iso.slice(5,7)}-${String(sequencial).padStart(2,'0')}`; };
  const defaultData = {
    units: [
      {id:'CC',name:'Cozinha Central',city:'São Paulo · SP',status:'Em dia',score:94,last:'Hoje · 09:42',routines:'12 / 12',issues:1},
      {id:'RS',name:'Restaurante Sabor',city:'Campinas · SP',status:'Atenção',score:76,last:'Ontem · 15:10',routines:'8 / 10',issues:1},
      {id:'EP',name:'Escola Primavera',city:'Santos · SP',status:'Em revisão',score:88,last:`${formatDate(diaDaDemo(-3))} · 11:30`,routines:'9 / 10',issues:1},
      {id:'HS',name:'Hospital São Lucas',city:'São Paulo · SP',status:'Em dia',score:96,last:`${formatDate(diaDaDemo(-4))} · 08:55`,routines:'11 / 11',issues:0}
    ],
    routines: [
      {time:'08:00',name:'Checklist de abertura',unit:'Cozinha Central',person:'Ana Nogueira',done:6,total:6,status:'Concluído'},
      {time:'09:00',name:'Temperatura de recebimento',unit:'Restaurante Sabor',person:'Marina Costa',done:4,total:5,status:'Em andamento'},
      {time:'11:30',name:'Verificação de armazenamento',unit:'Escola Primavera',person:'Júlia Ramos',done:0,total:8,status:'Programado'},
      {time:'14:30',name:'Visita de boas práticas',unit:'Restaurante Sabor',person:'Ana Nogueira',done:0,total:48,status:'Programado'}
    ],
    issues: [
      {id:'042',title:'Temperatura de recebimento acima do padrão',unit:'Restaurante Sabor',section:'Recebimento',person:'Marina Costa',date:diaDaDemo(-3),status:'Pendente',severity:'Alta'},
      {id:'038',title:'Completar identificação no armazenamento',unit:'Escola Primavera',section:'Armazenamento',person:'Júlia Ramos',date:diaDaDemo(-4),status:'Em andamento',severity:'Média'},
      {id:'031',title:'Validar o novo registro de higienização',unit:'Cozinha Central',section:'Higienização',person:'Ana Nogueira',date:diaDaDemo(-6),status:'Em verificação',severity:'Baixa'}
    ],
    actions: [
      {id:'A-042',title:'Revisar temperatura de recebimento',unit:'Restaurante Sabor',person:'Marina Costa',due:isoToday,status:'Pendente',source:'NC #042'},
      {id:'A-038',title:'Conferir identificação dos produtos',unit:'Escola Primavera',person:'Júlia Ramos',due:diaDaDemo(2),status:'Em andamento',source:'NC #038'},
      {id:'A-031',title:'Confirmar eficácia da higienização',unit:'Cozinha Central',person:'Ana Nogueira',due:diaDaDemo(1),status:'Em verificação',source:'NC #031'}
    ],
    appointments: [
      {id:'AG-14',date:isoToday,time:'09:00',title:'Checklist de abertura',unit:'Cozinha Central',person:'Ana Nogueira',type:'Rotina'},
      {id:'AG-15',date:isoToday,time:'14:30',title:'Visita de boas práticas',unit:'Restaurante Sabor',person:'Marina Costa',type:'Visita'},
      {id:'AG-16',date:diaDaDemo(2),time:'10:00',title:'Verificação de armazenamento',unit:'Escola Primavera',person:'Júlia Ramos',type:'Retorno'},
      {id:'AG-17',date:diaDaDemo(5),time:'13:00',title:'Revisão de documentos',unit:'Hospital São Lucas',person:'Ana Nogueira',type:'Revisão'}
    ],
    lots: [
      {id:codigoDaDemo(-2,2),product:'Molho de tomate',unit:'Cozinha Central',prepared:diaDaDemo(-2),expires:diaDaDemo(1),owner:'Marina Costa',status:'Vence em 1 dia'},
      {id:codigoDaDemo(-3,7),product:'Creme de baunilha',unit:'Restaurante Sabor',prepared:diaDaDemo(-3),expires:diaDaDemo(0),owner:'Marina Costa',status:'Vence hoje'},
      {id:codigoDaDemo(-3,2),product:'Purê de batata',unit:'Escola Primavera',prepared:diaDaDemo(-3),expires:diaDaDemo(3),owner:'Júlia Ramos',status:'No prazo'},
      {id:codigoDaDemo(-4,4),product:'Molho bechamel',unit:'Hospital São Lucas',prepared:diaDaDemo(-4),expires:diaDaDemo(-1),owner:'Ana Nogueira',status:'Vencido'}
    ],
    temperatures: [
      {time:'09:20',equipment:'Câmara fria 01',unit:'Cozinha Central',value:3.2,person:'Ana Nogueira',status:'Dentro da faixa'},
      {time:'08:40',equipment:'Geladeira de preparo',unit:'Escola Primavera',value:4.1,person:'Júlia Ramos',status:'Dentro da faixa'},
      {time:'Ontem · 15:05',equipment:'Balcão refrigerado',unit:'Restaurante Sabor',value:7.1,person:'Marina Costa',status:'Acompanhar'},
      {time:'Ontem · 11:30',equipment:'Câmara fria 02',unit:'Hospital São Lucas',value:2.8,person:'Ana Nogueira',status:'Dentro da faixa'}
    ],
    documents: [
      {name:'Manual de boas práticas',kind:'Documento',unit:'Cozinha Central',version:'v. 03',validity:'Vigente',review:diaDaDemo(35)},
      {name:'Laudo de potabilidade da água',kind:'Laudo',unit:'Restaurante Sabor',version:'2026 / 02',validity:'Renovar em 21 dias',review:diaDaDemo(21)},
      {name:'Procedimento de higienização',kind:'POP',unit:'Escola Primavera',version:'v. 02',validity:'Vigente',review:diaDaDemo(4)},
      {name:'Controle de pragas',kind:'Certificado',unit:'Hospital São Lucas',version:'2026 / 01',validity:'Renovar em 4 meses',review:diaDaDemo(117)}
    ],
    models: [
      {name:'Boas práticas de manipulação',items:48,ref:'RDC 216 · referência',status:'Publicado',type:'Checklist'},
      {name:'Abertura da cozinha',items:6,ref:'Rotina diária',status:'Publicado',type:'Checklist'},
      {name:'Recebimento de alimentos',items:16,ref:'Temperatura · integridade',status:'Em revisão',type:'Checklist'},
      {name:'Higienização de superfícies',items:8,ref:`Próxima revisão em ${formatDate(diaDaDemo(4))}`,status:'Versão 02',type:'POP'}
    ],
    roteiros: [],
    products: [
      {name:'Purê de batata rústico',category:'Guarnições',yield:'40 porções',cost:49.52,portion:1.24,price:4.13},
      {name:'Molho de tomate',category:'Molhos',yield:'22 porções',cost:36.30,portion:1.65,price:5.50},
      {name:'Creme de baunilha',category:'Sobremesas',yield:'18 porções',cost:42.12,portion:2.34,price:7.80}
    ],
    insumos: [
      {name:'Batata inglesa',unit:'Cozinha Central',cost:5.49,purchaseQuantity:1,purchaseUnit:'QUILO',allergens:[],mayContain:[],source:'TABELA_PUBLICA',reference:'TBCA',transgenic:false},
      {name:'Leite integral',unit:'Cozinha Central',cost:5.29,purchaseQuantity:1,purchaseUnit:'LITRO',allergens:['LEITE'],mayContain:[],source:'ROTULO_DO_FORNECEDOR',reference:'Rótulo do fornecedor',transgenic:false}
    ],
    fichas: [],
    team: [
      {initials:'AN',name:'Ana Nogueira',role:'Responsável técnica',access:'Carteira completa',unit:'7 unidades'},
      {initials:'MC',name:'Marina Costa',role:'Nutricionista',access:'Visitas, temperaturas e ações',unit:'Restaurante Sabor'},
      {initials:'JR',name:'Júlia Ramos',role:'Equipe da cozinha',access:'Rotinas, lotes e registros',unit:'Escola Primavera'}
    ],
    disposals: [],
    equipment: [],
    ocorrencias: []
  };
  function loadData() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return Object.fromEntries(Object.keys(defaultData).map(key => [key, Array.isArray(saved[key]) ? saved[key] : structuredClone(defaultData[key])]));
    } catch { return structuredClone(defaultData); }
  }
  let data = loadData();
  let account = null;
  const labels = {
    dashboard:'Visão geral',etiquetar:'Etiquetar',routines:'Rotinas e check-ins',issues:'Não conformidades',actions:'Plano de ação',agenda:'Agenda',reports:'Relatórios',lots:'Validades e lotes',temperatures:'Temperaturas',documents:'Documentos e POPs',appcc:'Plano APPCC',alergenos:'Alérgenos',manual:'Manual e POPs',legislation:'Legislação',suppliers:'Fornecedores',units:'Unidades',products:'Fichas técnicas',team:'Equipe e acessos',clients:'Clientes e contratos',mural:'Mural',trainings:'Treinamentos',recall:'Recolhimento',ocorrencias:'Ocorrências',settings:'Configurações'
  };
  const root = document.getElementById('view-root');
  const login = document.getElementById('login-screen');
  const portal = document.getElementById('portal-screen');
  const dialog = document.getElementById('form-dialog');
  let currentView = 'dashboard';
  // Módulos de área: o index.html traz só o que a entrada e a Visão geral usam; o resto
  // carrega quando a área abre. O ?v= de cada arquivo fica aqui (o cache dos estáticos com ?v= é imutável):
  // mudou o arquivo, mude a versão.
  const ARQUIVOS_DE_AREA={
    relatorios:'relatorios-pdf.js?v=20261102-1',exportacao:'exportacao.js?v=20261030-3',appcc:'appcc.js?v=20261101-20',
    qr:'qr.js?v=20261030-10',alergenos:'alergenos.js?v=20261101-20',boasPraticas:'boas-praticas.js?v=20261101-20',
    financeiro:'financeiro.js?v=20261030-11',clientes:'clientes.js?v=20261105-1',fornecedores:'fornecedores.js?v=20261101-20',
    legislacao:'legislacao.js?v=20261101-20',mural:'mural.js?v=20261101-20',treinamentos:'treinamentos.js?v=20261102-1',tutoriais:'tutoriais.js?v=20261102-2',
    etiquetas:'etiquetas.js?v=20261104-4',etiquetar:'etiquetar.js?v=20261104-2',recall:'recall.js?v=20261101-20'
  };
  const MODULOS_DA_AREA={
    reports:['relatorios','exportacao'],appcc:['relatorios','appcc'],alergenos:['relatorios','qr','alergenos'],manual:['relatorios','boasPraticas'],
    clients:['relatorios','financeiro','clientes'],suppliers:['fornecedores'],legislation:['legislacao'],mural:['mural'],
    trainings:['relatorios','treinamentos','tutoriais'],lots:['qr','etiquetas'],etiquetar:['qr','etiquetas','etiquetar'],recall:['relatorios','recall']
  };
  const BASE_DO_PORTAL=document.currentScript?.src||location.href;
  const scriptsCarregados=new Map(),scriptsProntos=new Set();
  function carregarScript(nome){
    if(scriptsCarregados.has(nome))return scriptsCarregados.get(nome);
    const promessa=new Promise((ok,falha)=>{
      const script=document.createElement('script');
      // async=false: os arquivos de uma área executam na ordem pedida (financeiro antes de clientes).
      script.src=new URL(ARQUIVOS_DE_AREA[nome],BASE_DO_PORTAL).href;script.async=false;
      script.onload=()=>{scriptsProntos.add(nome);ok();};
      script.onerror=()=>{scriptsCarregados.delete(nome);script.remove();falha(new Error('Não foi possível carregar esta área. Verifique a conexão e tente novamente.'));};
      document.head.append(script);
    });
    scriptsCarregados.set(nome,promessa);
    return promessa;
  }
  const carregarModulos=nomes=>Promise.all(nomes.map(carregarScript));
  // O recolhimento rastreia lotes baixados há mais de 90 dias: pede o snapshot completo junto com o módulo.
  const AREAS_COM_DADOS_COMPLETOS=new Set(['recall']);
  const areaCarregada=view=>(MODULOS_DA_AREA[view]||[]).every(nome=>scriptsProntos.has(nome))&&(!AREAS_COM_DADOS_COMPLETOS.has(view)||!account||!janela||Boolean(dadosCompletos));
  const carregarArea=view=>Promise.all([carregarModulos(MODULOS_DA_AREA[view]||[]),AREAS_COM_DADOS_COMPLETOS.has(view)?dadosCompletosDaConta():null]);
  // O gerente da área só é criado no primeiro uso, depois que o módulo carregou.
  function gerenteSobDemanda(criar){
    let instancia=null;
    return new Proxy({},{get:(_,prop)=>{instancia??=criar();const valor=instancia[prop];return typeof valor==='function'?valor.bind(instancia):valor;}});
  }
  // Snapshot da conta em janela (GET /v1/portal/snapshot?dias=90): medições, lotes baixados e respostas de visitas
  // dos últimos 90 dias; o resto vem completo. Depois de gravar, a recarga pede só o que mudou (?desde=).
  // Servidor sem a janela (não devolve "janela"): o portal fica como antes, com o snapshot completo.
  const DIAS_DA_JANELA=90;
  const LISTAS_DO_DELTA=['temperatures','lots','labels','disposals','routines','issues','actions','appointments','documents','ocorrencias'];
  let snapshotDaConta=null,janela=null,proximoDesde=null,dadosCompletos=null,carregandoCompletos=null;
  const dadosDe=snapshot=>snapshot?.dados??snapshot?.data??snapshot?.snapshot??snapshot;
  function guardarJanela(snapshot){
    snapshotDaConta=snapshot;
    janela=snapshot?.janela&&typeof snapshot.janela.desde==='string'?snapshot.janela:null;
    proximoDesde=janela?(janela.geradoEm||dadosDe(snapshot)?._geradoEm||null):null;
    return snapshot;
  }
  async function carregarSnapshotDaConta(){return guardarJanela(await api.loadSnapshot({dias:DIAS_DA_JANELA}));}
  function mesclarDelta(base,delta){
    const origem=dadosDe(base),mudou=dadosDe(delta)||{};
    for(const [key,value] of Object.entries(mudou)){
      // Unidades: o delta traz a lista inteira. Nova entra como veio; conhecida troca o cadastro e mantém os
      // agregados do último ?dias= (nota do dia, situação, pendências), que o delta calcula só sobre o que mudou;
      // a que sumiu saiu do escopo.
      if(key==='units'){
        if(!Array.isArray(value))continue;
        const anteriores=new Map((Array.isArray(origem.units)?origem.units:[]).map(unit=>[unit.id,unit]));
        const AGREGADOS=['daily','score','status','issues','last','routines'];
        origem.units=value.map(unit=>{const antiga=anteriores.get(unit.id);return antiga?{...unit,...Object.fromEntries(AGREGADOS.filter(k=>k in antiga).map(k=>[k,antiga[k]]))}:unit;});
        continue;
      }
      if(LISTAS_DO_DELTA.includes(key)&&Array.isArray(value)){
        const atual=Array.isArray(origem[key])?origem[key]:[];
        const porId=new Map(value.filter(item=>item?._recordId).map(item=>[item._recordId,item]));
        const existentes=new Set(atual.map(item=>item?._recordId).filter(Boolean));
        const novos=value.filter(item=>!item?._recordId||!existentes.has(item._recordId));
        origem[key]=[...novos,...atual.map(item=>porId.get(item?._recordId)||item)];
      }else origem[key]=value;
    }
    const excluidos=new Set((delta?.delta?.excluidos||[]).map(item=>item?.id).filter(Boolean));
    if(excluidos.size)for(const key of LISTAS_DO_DELTA)if(Array.isArray(origem[key]))origem[key]=origem[key].filter(item=>!excluidos.has(item?._recordId));
    for(const key of ['usuario','organizacao','identidade'])if(delta?.[key])base[key]=delta[key];
    return base;
  }
  // Recarga depois de gravar: com a janela, só o que mudou desde a última resposta; sem ela, o snapshot de sempre.
  async function recarregarSnapshot(){
    if(!snapshotDaConta||!proximoDesde)return carregarSnapshotDaConta();
    let delta;
    try{delta=await api.loadSnapshot({desde:proximoDesde});}
    catch(failure){if(failure?.codigo==='PARAMETROS_INVALIDOS')return carregarSnapshotDaConta();throw failure;}
    if(!delta?.delta)return guardarJanela(delta);
    mesclarDelta(snapshotDaConta,delta);
    proximoDesde=delta.delta.geradoEm||proximoDesde;
    return snapshotDaConta;
  }
  // Exportação, PDF e recolhimento sem período: o snapshot completo, pedido só quando a pessoa usa.
  function dadosCompletosDaConta(){
    if(!account||!janela)return Promise.resolve(data);
    if(dadosCompletos)return Promise.resolve(dadosCompletos);
    const dono=account;
    carregandoCompletos??=api.loadSnapshot().then(snapshot=>{
      const source=dadosDe(snapshot);
      const completos=Object.fromEntries(Object.keys(defaultData).map(key=>[key,Array.isArray(source?.[key])?source[key]:[]]));
      if(account===dono)dadosCompletos=completos;
      return completos;
    }).finally(()=>{carregandoCompletos=null;});
    return carregandoCompletos;
  }
  // Roda um gerador de documento com as listas completas no lugar das da janela.
  async function comDadosCompletos(fn){
    const completos=await dadosCompletosDaConta();
    if(completos===data)return fn();
    const salvo=data;
    data={...data,temperatures:completos.temperatures,lots:completos.lots,disposals:completos.disposals,routines:completos.routines};
    try{return fn();}finally{data=salvo;indexar();}
  }
  // Primeiro dia da janela no fuso das datas do portal.
  const DIA_SP=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
  const inicioDaJanela=()=>janela?DIA_SP.format(new Date(janela.desde)):'';
  const somarDiasIso=(iso,dias)=>{const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+dias);return d.toISOString().slice(0,10);};
  const diasEntre=(de,ate)=>Math.round((new Date(`${ate}T12:00:00Z`)-new Date(`${de}T12:00:00Z`))/86400000);
  const memberManager=window.SaniflowMembers.create({api,dialog,getAccount:()=>account,getUnits:()=>data.units,getTeam:()=>scopedPeople(),onChanged:()=>{if(currentView==='team'&&!portal.hidden)render('team');},refreshSnapshot:async()=>{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,'team');},toast})
  // Identidade da consultoria nos relatórios (configuracoes.js).
  const settingsManager=window.BopraConfiguracoes.create({api,getAccount:()=>account,demoName:()=>'Consultoria Nutri+ (prévia)',toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='settings'&&!portal.hidden)render('settings');}});
  // Biblioteca de legislação (legislacao.js): consulta para todos os perfis.
  const legislationManager=gerenteSobDemanda(()=>window.BopraLegislacao.create({podeAbrir:view=>isAllowed(view),abrirArea:view=>go(view),onChanged:()=>{if(currentView==='legislation'&&!portal.hidden)render('legislation');}}));
  // Clientes, contratos, horas e fornecedores (clientes.js, fornecedores.js): onda 2.
  const clientsManager=gerenteSobDemanda(()=>window.BopraClientes.create({api,dialog,getAccount:()=>account,getUnits:()=>data.units,paraRelatorio:()=>settingsManager.paraRelatorio(),toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='clients'&&!portal.hidden)render('clients');}}));
  // Treinamentos (treinamentos.js): cursos curtos, atribuição por unidade ou pessoa e registro em PDF.
  // Vídeos "Como usar o Bopra" (aba de Treinamentos). "Fazer agora" abre a área do vídeo e, já desenhada, o guia dela.
  function abrirComGuia(view){go(view);let tentativas=0;const esperar=()=>{if(currentView!==view)return;if(areaCarregada(view)&&!document.querySelector('#view-root [data-area-carregando]')){window.BopraGuia?.rever();return;}if(++tentativas<80)setTimeout(esperar,50);};setTimeout(esperar,50);}
  const tutorialsManager=gerenteSobDemanda(()=>window.BopraTutoriais.create({dialog,podeVer:view=>isAllowed(view),abrirArea:abrirComGuia,pessoa:()=>account?account.id:`demo:${currentPerson().name}`,onChanged:()=>{if(currentView==='trainings'&&!portal.hidden)render('trainings');}}));
  const trainingsManager=gerenteSobDemanda(()=>window.BopraTreinamentos.create({api,dialog,tutoriais:tutorialsManager,getAccount:()=>account,getUnits:()=>data.units,getRole:()=>currentPerson().role,paraRelatorio:()=>settingsManager.paraRelatorio(),toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='trainings'&&!portal.hidden)render('trainings');}}));
  const suppliersManager=gerenteSobDemanda(()=>window.BopraFornecedores.create({api,dialog,getAccount:()=>account,toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='suppliers'&&!portal.hidden)render('suppliers');}}));
  // Mural de avisos (mural.js): onda 3, item 11.
  const muralManager=gerenteSobDemanda(()=>window.BopraMural.create({api,dialog,getAccount:()=>account,getUnits:()=>data.units,pessoa:()=>currentPerson(),toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='mural'&&!portal.hidden)render('mural');}}));
  const alertsManager=window.BopraAvisos.create({api,getAccount:()=>account,demoName:()=>'Consultoria Nutri+ (prévia)',toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='settings'&&!portal.hidden)render('settings');}});
  // Aparelhos da cozinha (item 9): seção própria em Equipe e membros.
  const kitchenDevicesManager=window.BopraAparelhos.create({api,getAccount:()=>account,toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='team'&&!portal.hidden)render('team');}});
  // Exportação CSV de todos os registros (exportacao.js), aberta em Relatórios.
  const exportManager=gerenteSobDemanda(()=>window.BopraExportacao.create({api,dialog,toast:(...args)=>toast(...args),getAccount:()=>account,getData:()=>dadosCompletos||data,getUnits:()=>account?data.units:scopedUnits(),getActiveUnit:()=>activeUnitId,podeVer:view=>isAllowed(view),pessoa:()=>currentPerson(),organizacao:()=>account?(account.organization?.nome||account.organization?.name||'Organização'):'Consultoria Nutri+ (prévia)'}));
  // Manual de Boas Práticas e POPs (boas-praticas.js, G3): montados do cadastro; a RT completa, valida e cada PDF vai para Documentos.
  const manualManager=gerenteSobDemanda(()=>window.BopraBoasPraticas.create({api,dialog,getAccount:()=>account,getData:()=>data,getUnits:()=>scopedUnits(),getActiveUnitId:()=>activeUnitId,getOrganization:()=>account?(account.organization?.nome||account.organization?.name||''):'Consultoria Nutri+ (prévia)',paraRelatorio:()=>settingsManager.paraRelatorio(),saveChange:(...args)=>saveAccountChange(...args),toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='manual'&&!portal.hidden)render('manual');}}));
  // Plano APPCC (appcc.js): gerado das fichas, equipamentos e produtos; a RT valida e o PDF vai para Documentos.
  const appccManager=gerenteSobDemanda(()=>window.BopraAppcc.create({api,dialog,getAccount:()=>account,getData:()=>data,getUnits:()=>scopedUnits(),getActiveUnitId:()=>activeUnitId,getOrganization:()=>account?(account.organization?.nome||account.organization?.name||''):'Consultoria Nutri+ (prévia)',paraRelatorio:()=>settingsManager.paraRelatorio(),saveChange:(...args)=>saveAccountChange(...args),toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='appcc'&&!portal.hidden)render('appcc');}}));
  // Alérgenos para o salão (alergenos.js, G11): matriz por unidade, PDF e página pública por QR.
  const alergenosManager=gerenteSobDemanda(()=>window.BopraAlergenos.create({api,dialog,getAccount:()=>account,getData:()=>data,getUnits:()=>scopedUnits(),getActiveUnitId:()=>activeUnitId,organizacao:()=>account?(account.organization?.nome||account.organization?.name||''):'Consultoria Nutri+ (prévia)',paraRelatorio:()=>settingsManager.paraRelatorio(),toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='alergenos'&&!portal.hidden)render('alergenos');}}));
  // Etiquetas em PDF com registro e recolhimento (etiquetas.js, recall.js): itens 14 e 15.
  // Etiquetar (proposta aprovada em 04/11/2026): muitos produtos de uma vez, um PDF só.
  const etiquetarManager=gerenteSobDemanda(()=>window.BopraEtiquetar.create({api,getAccount:()=>account,getData:()=>data,inScope:items=>inScope(items),getEtiquetas:()=>labelsManager,
    recarregar:async()=>{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,currentView);},toast:(...args)=>toast(...args),
    onChanged:()=>{if(currentView==='etiquetar'&&!portal.hidden)render('etiquetar');}}));
  const labelsManager=gerenteSobDemanda(()=>window.BopraEtiquetas.create({api,dialog,getAccount:()=>account,getData:()=>data,saveChange:(...args)=>saveAccountChange(...args),toast:(...args)=>toast(...args)}));
  const recallManager=gerenteSobDemanda(()=>window.BopraRecall.create({api,dialog,getAccount:()=>account,getData:()=>dadosCompletos||data,pessoa:()=>currentPerson(),organizacao:()=>account?(account.organization?.nome||account.organization?.name||'Organização'):'Consultoria Nutri+ (prévia)',paraRelatorio:()=>settingsManager.paraRelatorio(),recarregar:async()=>{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,'recall');},toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='recall'&&!portal.hidden)render('recall');}}));
  // Ocorrências e reclamações (ocorrencias.js): G8.
  const ocorrenciasManager=window.BopraOcorrencias.create({api,dialog,getAccount:()=>account,getData:()=>data,getUnits:()=>scopedUnits(),getActiveUnit:()=>activeUnitId,pessoa:()=>currentPerson(),podeAbrir:view=>isAllowed(view),abrirRecall:id=>comModulos(MODULOS_DA_AREA.recall,()=>{recallManager.abrirLote(id);go('recall');}),recarregar:async()=>{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,'ocorrencias');},toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='ocorrencias'&&!portal.hidden)render('ocorrencias');}});
  // Manutenção, chamados e calibração por equipamento (manutencao.js): G9.
  const manutencaoManager=window.BopraManutencao.create({api,dialog,getAccount:()=>account,getData:()=>data,getActiveUnit:()=>activeUnitId,toast:(...args)=>toast(...args),onChanged:()=>{if(currentView==='dashboard'&&!portal.hidden)render('dashboard');}});
  // Prévia flutuante de lote, equipamento e NC (previa.js): o nome do item abre o mini-cartão com as ações de sempre.
  const previaManager=window.BopraPrevia.create({getData:()=>data,getAccount:()=>account,getView:()=>currentView,lotByKey,equipmentById,leiturasExtras:()=>historicoAtivo()?historicoTemp.itens:[],statusClass,pill,readingBar,formatDate,numero:v=>umaCasa.format(v),protegerAcoes:applyAccountGuards,podeAbrir:view=>isAllowed(view),podeRegistrarAcaoNaLeitura:t=>Boolean(account?.writeUnitsByModule?.temperaturas?.includes(t._unitId))});
  // Rotinas da equipe com cobrança e check-in da visita (rotinas.js): G18 e G7.
  const rotinasManager=window.BopraRotinas.create({api,dialog,getAccount:()=>account,getData:()=>data,getUnits:()=>scopedUnits(),getActiveUnit:()=>activeUnitId,toast:(...args)=>toast(...args),onChanged:()=>{if(['dashboard','routines'].includes(currentView)&&!portal.hidden)render(currentView);}});
  let activeModelTab = 'all';
  let activeUnitId='all';
  const scopeKey=()=>account?`saniflow-unit:${account.id}:${account.organization?.id||''}`:'';
  const temperatureFilters={equipment:'all',from:'',to:'',status:'all'};
  const reportFilters={unit:'all',range:'Últimos 30 dias',model:'all'};
  let searchTimer;
  const fallbackSession=new Map();
  const PERSON_KEY='saniflow-demo-person';
  const accessByRole={
    'Responsável técnica':Object.keys(labels),
    'Nutricionista':['dashboard','etiquetar','routines','issues','actions','agenda','reports','lots','temperatures','documents','appcc','alergenos','manual','legislation','suppliers','units','products','clients','mural','settings','trainings','recall','ocorrencias'],
    'Equipe da cozinha':['dashboard','etiquetar','routines','lots','products','temperatures','alergenos','legislation','suppliers','mural','trainings','ocorrencias'],
    'Cliente':['dashboard','routines','issues','reports','lots','temperatures','documents','alergenos','legislation','units','products','mural','trainings','ocorrencias']
  };
  function refreshToday(){today=new Date();isoToday=toLocalIso(today);document.getElementById('today-date').textContent=fullDate.format(today);}
  refreshToday();
  // Aba aberta de um dia para o outro: na virada, a tela aberta passa para o dia novo sem recarregar.
  function followDayChange(){if(toLocalIso(new Date())===isoToday)return;refreshToday();if(!portal.hidden&&!dialog.open)render();}
  setInterval(followDayChange,60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)followDayChange();});
  // Rótulos da organização no topo, como vêm no HTML: voltam a eles ao sair da conta.
  const signedOutLabels=[...document.querySelectorAll('.workspace-picker b,.breadcrumb>span')].map(node=>[node,node.textContent]);
  function persist() { if(account){toast('Este registro não foi salvo. A edição web será habilitada após concluir a sincronização da conta.','error');return false;}try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data));return true; } catch { toast('O navegador não conseguiu salvar estes dados demonstrativos.','error');return false; } }
  function getSession(key){try{return window.sessionStorage.getItem(key);}catch{return fallbackSession.get(key)||null;}}
  function setSession(key,value){fallbackSession.set(key,value);try{window.sessionStorage.setItem(key,value);}catch{}}
  function removeSession(key){fallbackSession.delete(key);try{window.sessionStorage.removeItem(key);}catch{}}
  function initials(name) { return String(name||'').split(/\s+/).map(part=>part[0]||'').join('').slice(0,2).toUpperCase(); }
  function accountRole(){const raw=String(account?.role||'CLIENTE').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();if(raw.includes('RESPONSAVEL'))return 'Responsável técnica';if(raw.includes('NUTRICION'))return 'Nutricionista';if(raw.includes('COZINHA'))return 'Equipe da cozinha';return 'Cliente';}
  function currentPerson(){if(account)return {id:account.id,name:account.name,initials:initials(account.name),role:accountRole(),unit:'Todas as unidades',access:'Acesso por organização'};const name=getSession(PERSON_KEY);return data.team.find(person=>person.name===name)||data.team[0];}
  // País da empresa (api/src/paises.js): a conta só abre os serviços do país. A
  // demonstração é de uma empresa no Brasil.
  const SERVICO_DA_AREA={legislation:'legislacao'};
  function hasService(service){return !account?.region||account.region.servicos?.includes(service)===true;}
  // Áreas que dependem de um módulo liberado na unidade (unit_memberships.modules):
  // o menu segue o que a pessoa recebeu, não só o perfil. A gestão tem todos.
  const MODULO_DA_AREA={lots:'validades',products:'validades',etiquetar:'validades',routines:'visitas',temperatures:'temperaturas'};
  function hasModule(view){
    const module=MODULO_DA_AREA[view];
    if(!account||!module||account.canManageUnits)return true;
    const byModule=account.readUnitsByModule||(accountRole()==='Equipe da cozinha'?account.writeUnitsByModule:null);
    return !byModule||(byModule[module]||[]).length>0;
  }
  function isAllowed(view){if(SERVICO_DA_AREA[view]&&!hasService(SERVICO_DA_AREA[view]))return false;if(!hasModule(view))return false;if(account&&view==='team'&&account.canManageUnits)return true;return accessByRole[currentPerson().role]?.includes(view)??view==='dashboard';}
  function scopedUnits(){if(account)return activeUnitId==='all'?data.units:data.units.filter(unit=>unit.id===activeUnitId);const person=currentPerson();return person.role==='Responsável técnica'?data.units:data.units.filter(unit=>unit.name===person.unit);}
  function scopedPeople(){if(account)return activeUnitId==='all'?data.team:data.team.filter(person=>person.unitIds?.includes(activeUnitId));const person=currentPerson();return person.role==='Responsável técnica'?data.team:data.team.filter(item=>item.name===person.name||item.unit===person.unit);}
  function inScope(items){if(account)return activeUnitId==='all'?items:items.filter(item=>(item._unitId||item.unitId)===activeUnitId);const person=currentPerson();return person.role==='Responsável técnica'?items:items.filter(item=>!item.unit||item.unit===person.unit||item.unit==='Todas as unidades');}
  function renderUnitContext(){
    if(!account)return '';
    return `<section class="unit-context" aria-label="Contexto da operação"><label class="field-label">Unidade em foco<select data-unit-context><option value="all" ${activeUnitId==='all'?'selected':''}>Todas as unidades autorizadas</option>${data.units.map(unit=>`<option value="${escapeHtml(unit.id)}" ${activeUnitId===unit.id?'selected':''}>${escapeHtml(unit.name)} · ${escapeHtml(unit.city)} · ${escapeHtml(unit.id.slice(0,8))}</option>`).join('')}</select></label><p>Indicadores, registros, busca e exportações acompanham esta seleção.</p></section>`;
  }
  function selectUnitContext(id,view=currentView){
    if(!account||(id!=='all'&&!data.units.some(unit=>unit.id===id)))return;
    activeUnitId=id;
    setSession(scopeKey(),id);
    reportFilters.unit='all';reportFilters.model='all';temperatureFilters.equipment='all';
    reiniciarListas();Object.assign(routineFilters,{unit:'all',status:'all'});
    document.getElementById('search-results').hidden=true;
    document.getElementById('global-search').value='';
    go(view);
  }
  function updateIdentity(){const person=currentPerson();document.querySelector('[data-action="sign-out"]')?.setAttribute('aria-label',account?'Sair da conta':'Sair da demonstração');document.querySelector('[data-action="profile"]')?.setAttribute('aria-label',account?'Informações do perfil':'Alternar perfil demonstrativo');document.querySelectorAll('[data-profile-initials]').forEach(node=>node.textContent=person.initials||initials(person.name));document.querySelectorAll('[data-profile-name]').forEach(node=>node.textContent=person.name);document.querySelectorAll('[data-profile-role]').forEach(node=>node.textContent=person.role);const orgName=account?.organization?.nome||account?.organization?.name||'Organização';document.querySelectorAll('.workspace-picker b,.breadcrumb>span').forEach(node=>{if(account)node.textContent=orgName;});document.querySelector('.workspace-picker small').textContent=account?(data.units.find(unit=>unit.id===activeUnitId)?.name||'Todas as unidades'):'Plano demonstrativo';document.querySelector('.demo-ribbon').hidden=Boolean(account);document.querySelectorAll('.nav-item[data-view]').forEach(node=>node.hidden=!isAllowed(node.dataset.view));document.querySelectorAll('[data-nav-count]').forEach(node=>{const items=node.dataset.navCount==='routines'?inScope(data.routines):inScope(data.issues);node.textContent=String(items.length);});const avisos=document.querySelector('[data-avisos-dot]');if(avisos)avisos.hidden=!inScope(data.issues).some(item=>item.status!=='Concluída');document.querySelectorAll('.nav-heading').forEach(heading=>{let sibling=heading.nextElementSibling;let visible=false;while(sibling&&!sibling.classList.contains('nav-heading')){if(sibling.matches('.nav-item')&&!sibling.hidden)visible=true;sibling=sibling.nextElementSibling;}heading.hidden=!visible;});}
  function statusClass(status) {
    if (/vencido|alta|pendente|atrasad|fora da faixa|devolvida/i.test(status)) return 'status-danger';
    if (/atenção|revisão|em andamento|hoje|acompanhar|renovar|vence|aguardando/i.test(status)) return 'status-warn';
    if (/em verificação/i.test(status)) return 'status-info';
    if (/em dia|concluído|vigente|no prazo|dentro da faixa|publicado|aprovada/i.test(status)) return 'status-good';
    return '';
  }
  function pill(status) { return `<span class="status-pill ${statusClass(status)}">${escapeHtml(status)}</span>`; }
  function pageHeader(kicker,title,description,actions='') { return `<header class="page-header"><div class="page-header-copy"><h1 tabindex="-1">${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div><div class="page-header-actions">${actions}</div></header>`; }
  function button(text,action,secondary=false,extra='') { return `<button class="button ${secondary?'button-secondary':'button-primary'} button-small" type="button" data-action="${escapeHtml(action)}" ${extra}>${escapeHtml(text)}</button>`; }
  function monogram(unit) { const u=data.units.find(item=>item.name===unit); return `<span class="unit-monogram ${u?.status==='Em dia'?'ok':u?.status==='Atenção'?'warm':''}">${escapeHtml(initials(u?.name||unit))}</span>`; }
  function unitCell(unit) { return `<span class="inline-unit">${monogram(unit)}<span><b>${escapeHtml(unit)}</b><small>${escapeHtml(data.units.find(item=>item.name===unit)?.city||'Unidade')}</small></span></span>`; }
  // Ícones de traço único dos indicadores. A chave antiga (o símbolo que o indicador usava) escolhe o desenho e a cor do quadro.
  const ICON_PATHS={
    alerta:'<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    ok:'<path d="m5 12 5 5 9-10"/>',
    relogio:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    lista:'<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
    camera:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    bandeira:'<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    alvo:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 11.5v1"/>',
    sobe:'<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
    desce:'<path d="M3 7l6 6 4-4 8 8"/><path d="M14 17h7v-7"/>',
    faixa:'<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
    termometro:'<path d="M14 4v10.5a4 4 0 1 1-4 0V4a2 2 0 1 1 4 0z"/>',
    sino:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    agenda:'<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    ciclo:'<path d="M20 11a8 8 0 0 0-14.7-4.4L3 9M3 4v5h5M4 13a8 8 0 0 0 14.7 4.4L21 15M21 20v-5h-5"/>',
    livro:'<path d="M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z"/>',
    dinheiro:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
    documento:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    unidade:'<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M3 21h18M8 8h3M8 12h3M8 16h3"/>'
  };
  const METRIC_SYMBOLS={'!':['alerta','danger'],'✓':['ok','good'],'◷':['relogio','warn'],'☷':['lista','info'],'▧':['camera','info'],'◇':['bandeira','info'],'◎':['alvo','info'],'↗':['sobe','warn'],'↓':['desce','info'],'↔':['faixa','info'],'♨':['termometro','info'],'⏱':['sino','warn'],'▦':['agenda','info'],'↻':['ciclo','info'],'§':['livro','info'],'R$':['dinheiro','info']};
  function svgIcon(name){return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name]||ICON_PATHS.lista}</svg>`;}
  function metricSymbol(symbol,tone){const [name,defaultTone]=METRIC_SYMBOLS[symbol]||(ICON_PATHS[symbol]?[symbol,'info']:['lista','info']);return `<i class="metric-symbol tone-${tone||defaultTone}" aria-hidden="true">${svgIcon(name)}</i>`;}
  function metric(label,value,foot,symbol,trend='') { const critical=symbol==='!'&&/^[1-9]\d*$/.test(String(value).trim()); return `<article class="card metric-card${critical?' kpi-danger':''}"><div class="metric-top"><span>${escapeHtml(label)}</span>${metricSymbol(symbol)}</div><strong class="metric-value">${value}</strong><div class="metric-foot">${trend?`<b class="positive">${escapeHtml(trend)}</b> `:''}${escapeHtml(foot)}</div></article>`; }
  function statusOptions(current, options) { return options.map(status=>`<option value="${escapeHtml(status)}" ${status===current?'selected':''}>${escapeHtml(status)}</option>`).join(''); }
  function appointmentRows() { return [...data.appointments].sort((a,b)=>`${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)); }
  // Barra de leitura: trilho no fundo claro do estado e preenchimento na cor do estado. A faixa do equipamento ocupa 80% do trilho;
  // acima do máximo a barra passa desse ponto. Sem faixa conhecida, vale a referência da demonstração (0 a 5 °C).
  function readingBar(item,text){
    const equipment=item._equipmentId?equipmentById(item._equipmentId):null;
    const min=Number.isFinite(equipment?.minimum)?equipment.minimum:0,max=Number.isFinite(equipment?.maximum)?equipment.maximum:5;
    const value=Number(item.value),known=item.value!==null&&item.value!==undefined&&item.value!==''&&Number.isFinite(value);
    const width=known?Math.max(8,Math.min(100,((value-min)/((max-min)||1))*80)):0;
    const tone=statusClass(item.status||'').replace('status-','')||'info';
    return `<span class="reading-bar tone-${known?tone:'empty'}"><i style="width:${width}%"></i><b class="reading">${text}</b></span>`;
  }
  function dayBlock(iso){
    if(typeof iso!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(iso))return '';
    const date=new Date(`${iso}T12:00:00`);if(Number.isNaN(date.getTime()))return '';
    const month=date.toLocaleDateString(i18n?.locale()||'pt-BR',{month:'short'}).replace('.','');
    return `<span class="day-block" aria-hidden="true"><b>${String(date.getDate()).padStart(2,'0')}</b><small>${escapeHtml(month)}</small></span>`;
  }
  // Quantas ações corretivas em andamento o painel do dia lista antes de resumir as demais.
  const DASHBOARD_ACTIONS_LISTED=3;
  // Pendências da Visão geral: a lista do último render, para o "Mostrar mais" acrescentar linhas sem refazer a tela.
  let pendingList={listed:[],foldedRow:''};
  function pendingRow(item,index){const toneName=status=>['danger','warn','ok'][statusClass(status)==='status-danger'?0:statusClass(status)==='status-warn'?1:2];return `<tr class="pending-row tone-${toneName(item.status)}${index===0?' is-selected':''}"><td><b>${item.previa?previaManager.gatilho(item.previa[0],item.previa[1],escapeHtml(item.title)):escapeHtml(item.title)}</b><small><span class="pending-kind">${escapeHtml(item.kind)}</span> · ${escapeHtml(item.sub)}</small></td><td>${escapeHtml(item.unit||'—')}</td><td>${escapeHtml(item.person||'—')}</td><td>${pill(item.status)}</td><td><button class="inline-link" type="button" data-action="${escapeHtml(item.action[1])}">${escapeHtml(item.action[0])} →</button></td></tr>`;}
  function pendingTableBody(){const {listed,foldedRow}=pendingList;return listed.slice(0,limiteDaLista('pending')).map(pendingRow).join('')+(listed.length<=limiteDaLista('pending')?foldedRow:'');}
  function renderDashboard() {
    const units=scopedUnits(),routines=inScope(data.routines),issues=inScope(data.issues),actions=inScope(data.actions),appointments=inScope(appointmentRows());
    const lots=isAllowed('lots')?inScope(data.lots):[],temperatures=isAllowed('temperatures')?inScope(data.temperatures):[];
    const openIssues=issues.filter(item=>item.status!=='Concluída');
    const openActions=isAllowed('actions')?actions.filter(item=>item.status!=='Concluída'):[];
    const lotsDue=lots.filter(lot=>/vencido|vence/i.test(lot.status||''));
    const deviations=temperatures.filter(item=>/acompanhar|fora da faixa/i.test(item.status||''));
    const completed=routines.filter(item=>item.status==='Concluído').length;
    const person=currentPerson(),name=escapeHtml(person.name.split(' ')[0]),kitchen=person.role==='Equipe da cozinha';
    const celsius=value=>Number.isFinite(Number(value))?`${umaCasa.format(Number(value))} °C`:'—';
    const tone=status=>statusClass(status)==='status-danger'?0:statusClass(status)==='status-warn'?1:2;
    const pending=[
      ...deviations.filter(item=>!item.correction||!item.decision||item.decision==='DEVOLVIDA').filter(item=>!(item.decision==='AGUARDANDO'&&account?.canManageUnits)).map(item=>({kind:'Temperatura',title:`${item.equipment} · ${celsius(item.value)}`,sub:`${item.time||''} · leitura de ${item.person||'responsável não informado'}`,unit:item.unit,person:item.person,status:item.status,value:celsius(item.value),previa:['leitura',previaManager.chaveDaLeitura(item)],action:account&&item._recordId&&account.writeUnitsByModule?.temperaturas?.includes(item._unitId)?['Registrar ação',`temperature-action:${item._recordId}`]:['Abrir temperaturas','go:temperatures']})),
      ...(account?.canManageUnits?temperatures.filter(item=>item.decision==='AGUARDANDO').map(item=>({kind:'Aprovação',title:`${item.equipment} · ${celsius(item.value)}`,sub:`ação de ${item.correctionBy||'equipe'}: ${item.correction}`,unit:item.unit,person:item.correctionBy,status:'Aguardando aprovação',action:['Aprovar ação',`temperature-approve:${item._recordId}`]})):[]),
      ...lotsDue.map(lot=>({kind:'Lote',title:`${lot.product} · ${lot.id}`,sub:`validade ${formatDate(lot.expires)}${lot.owner?` · ${lot.owner}`:''}`,unit:lot.unit,person:lot.owner,status:lot.status,previa:['lote',lotKey(lot)],action:lot.status==='Vencido'?['Dar baixa',`dispose-lot:${lotKey(lot)}`]:['Abrir validades','go:lots']})),
      ...ocorrenciasManager.pendencias(),
      ...manutencaoManager.pendencias(),
      ...rotinasManager.pendencias(),
      ...[...openActions].sort((a,b)=>String(a.due||'9999').localeCompare(String(b.due||'9999'))).map(item=>({kind:'Ação corretiva',title:item.title,previa:['nc',previaManager.ncDaAcao(item)],sub:`${item.source||'Plano de ação'} · prazo ${formatDate(item.due)}`,unit:item.unit,person:item.person,status:item.status,action:account?(item._recordId?['Atualizar ação',`action-transition:${item._recordId}`]:['Abrir plano de ação','go:actions']):['Registrar ação',`verify-action:${item.id}`]}))
    ].sort((a,b)=>tone(a.status)-tone(b.status));
    const critical=pending.filter(item=>tone(item.status)===0).length,attention=pending.filter(item=>tone(item.status)===1).length;
    // Ações corretivas em andamento já têm responsável e prazo: o painel do dia mostra as de prazo mais próximo e
    // resume as demais numa linha que leva ao Plano de ação. Atrasadas (vermelhas) e tudo o que pede decisão continuam listados.
    const inProgress=pending.filter(item=>item.kind==='Ação corretiva'&&tone(item.status)!==0);
    const folded=inProgress.length>DASHBOARD_ACTIONS_LISTED?inProgress.slice(DASHBOARD_ACTIONS_LISTED):[];
    const listed=folded.length?pending.filter(item=>!folded.includes(item)):pending;
    const toneName=status=>['danger','warn','ok'][tone(status)];
    const foldedRow=folded.length?`<tr class="pending-row pending-summary tone-warn"><td><b>Mais ${folded.length} ${folded.length===1?'ação corretiva':'ações corretivas'} em andamento</b><small><span class="pending-kind">Ação corretiva</span> · com responsável e prazo; acompanhe no Plano de ação</small></td><td>—</td><td>—</td><td>${pill('Em andamento')}</td><td><button class="inline-link" type="button" data-action="go:actions">Abrir plano de ação →</button></td></tr>`:'';
    pendingList={listed,foldedRow};
    const pendingRows=pendingTableBody();
    const kpi=(label,value,foot,state='',symbol='lista',progress=null)=>`<article class="card metric-card kpi${state?` kpi-${state}`:''}"><div class="metric-top"><span>${escapeHtml(label)}</span>${metricSymbol(symbol,state==='danger'?'danger':state==='warn'?'warn':undefined)}</div><strong class="metric-value">${value}</strong>${progress===null?'':`<div class="metric-progress" aria-hidden="true"><i style="width:${Math.round(Math.max(0,Math.min(1,progress))*100)}%"></i></div>`}<div class="metric-foot">${escapeHtml(foot)}</div></article>`;
    const ratio=(done,total)=>total?done/total:0;
    const unitRows=units.map(unit=>`<tr><td>${unitCell(unit.name)}</td><td>${window.BopraNotaDoDia.celula(unit,!account)}</td><td>${escapeHtml(unit.last)}</td><td>${escapeHtml(unit.routines)}</td><td>${unit.issues}</td><td>${pill(unit.status)}</td></tr>`).join('');
    const readingRows=temperatures.slice(0,6).map(item=>`<tr><td class="cell-mono">${escapeHtml(item.time||'')}</td><td><b>${previaManager.gatilho('leitura',previaManager.chaveDaLeitura(item),escapeHtml(item.equipment))}</b><small>${escapeHtml(item.unit)}</small></td><td class="reading-cell">${readingBar(item,celsius(item.value))}</td><td>${escapeHtml(item.person||'—')}</td><td>${pill(item.status)}</td></tr>`).join('');
    const top=pending[0];
    const panel=top?`<section class="card day-panel" aria-label="Pendência em destaque"><header>${pill(top.status)}<h2>${escapeHtml(top.title)}</h2><p>${escapeHtml(top.kind)} · ${escapeHtml(top.unit||'—')}${top.person?` · ${escapeHtml(top.person)}`:''}</p></header>${top.value?`<div class="day-panel-reading"><b class="${statusClass(top.status)}">${escapeHtml(top.value)}</b><span>leitura registrada</span></div>`:''}<p class="day-panel-meta">${escapeHtml(top.sub)}</p><p class="day-panel-hint">A pendência só encerra com a ação registrada, o responsável e, quando couber, a verificação de eficácia. O registro guarda quem fez e quando.</p><div class="day-panel-actions"><button class="button button-primary button-small" type="button" data-action="${escapeHtml(top.action[1])}">${escapeHtml(top.action[0])}</button></div></section>`
      :`<section class="card day-panel"><header>${pill('Em dia')}<h2>Nenhuma pendência aberta</h2><p>${account?'Os registros sincronizados não têm desvio sem ação, lote vencido sem baixa ou ação em aberto.':'Nesta prévia não há pendências para o seu perfil.'}</p></header></section>`;
    const next=kitchen
      ? temperatures.slice(0,3).map(item=>`<div class="list-row"><i class="list-icon">${svgIcon('termometro')}</i><div><b>${escapeHtml(item.equipment)} · ${celsius(item.value)}</b><small>${escapeHtml(item.time)} · ${escapeHtml(item.status)}</small></div></div>`).join('')
      : appointments.slice(0,3).map(item=>`<div class="list-row appointment-row">${dayBlock(item.date)}<div><b>${escapeHtml(item.title)}</b><small>${formatDate(item.date)} · ${escapeHtml(item.time)} · ${escapeHtml(item.unit)}</small></div></div>`).join('');
    return `<header class="page-header page-header-greeting"><div class="page-header-copy"><h1 tabindex="-1">${greeting()}, <span class="greeting-name">${name}</span>.</h1><p>Pendências da operação, leituras recentes e situação das unidades.</p></div><div class="page-header-actions">${isAllowed('agenda')?button('Abrir agenda','go:agenda',true):''}</div></header>
      <div class="metrics-row">${kitchen
        ?`${kpi('Leituras para acompanhar',String(deviations.length),'fora da faixa ou sem ação',deviations.length?'danger':'','!')}${kpi('Lotes vencendo ou vencidos',String(lotsDue.length),'na unidade atribuída',lotsDue.length?'warn':'','◷')}${kpi('Medições recentes',String(temperatures.length),account?'na unidade atribuída':'da unidade atribuída','','♨')}${kpi('Rotinas concluídas',`${completed}<small>/${routines.length}</small>`,account?'registros sincronizados':'na prévia de hoje','','✓',ratio(completed,routines.length))}`
        :`${kpi('Pendências críticas',String(critical),critical?'pedem ação antes de tudo':'nenhum desvio crítico aberto',critical?'danger':'','!')}${kpi('Pedem atenção',String(attention),'lotes perto do prazo e ações em andamento','','◷')}${kpi('Visitas concluídas',`${completed}<small>/${routines.length}</small>`,account?'registros sincronizados':'registradas na prévia de hoje','','✓',ratio(completed,routines.length))}${kpi(isAllowed('issues')?'NCs em aberto':'Unidades acompanhadas',String(isAllowed('issues')?openIssues.length:units.length),isAllowed('issues')?`em ${units.length} ${units.length===1?'unidade':'unidades'}`:(account?'na sua carteira':'na carteira demonstrativa'),'',isAllowed('issues')?'◇':'unidade')}`}</div>
      ${renderOnboarding()}
      <div class="dashboard-grid"><div class="stack">
      <section class="card"><div class="card-heading card-heading-bar"><div><h2>Pendências</h2></div><div class="card-tags">${critical?`<span class="status-pill status-danger">${critical} ${critical===1?'crítica':'críticas'}</span>`:''}${attention?`<span class="status-pill status-warn">${attention} atenção</span>`:''}</div></div><div class="table-wrap pending-wrap" tabindex="0" role="region" aria-label="Lista de pendências"><table class="pending-table" data-list="pending"><thead class="pending-head"><tr><th>PENDÊNCIA</th><th>UNIDADE</th><th>RESPONSÁVEL</th><th>ESTADO</th><th><span class="visually-hidden">Ação</span></th></tr></thead><tbody>${pendingRows||`<tr><td colspan="5"><div class="empty-state"><b>Nada pendente</b>${account?'Desvios, lotes e ações abertas aparecem aqui assim que forem sincronizados.':'Nenhuma pendência para este perfil na prévia.'}</div></td></tr>`}</tbody></table></div>${maisLinhas('pending',listed.length)}</section></div>
      <aside class="stack day-aside">${panel}
      <section class="card card-pad${isAllowed('agenda')?' appointments-card':''}"><div class="card-heading"><div><span class="card-kicker">${isAllowed('agenda')?'Agenda':'Registros'}</span><h2>${isAllowed('agenda')?'Próximos compromissos':'Últimas medições'}</h2></div>${isAllowed('agenda')?'<button class="card-link" type="button" data-action="go:agenda">Ver tudo →</button>':''}</div><div class="row-list">${next||`<p class="empty-state">${account?'Nenhum registro disponível.':'Nenhum registro nesta prévia.'}</p>`}</div></section>
      ${account?'':'<div class="callout"><b>Dados de exemplo.</b> O que você registrar aqui fica só neste navegador.</div>'}</aside></div>
      <div class="stack dashboard-lower">
      ${isAllowed('temperatures')?`<section class="card"><div class="card-heading card-heading-bar"><div><h2>Leituras recentes</h2></div><button class="card-link" type="button" data-action="go:temperatures">Ver temperaturas →</button></div><div class="table-wrap"><table><thead><tr><th>HORÁRIO</th><th>EQUIPAMENTO</th><th>LEITURA</th><th>RESPONSÁVEL</th><th>RESULTADO</th></tr></thead><tbody>${readingRows||`<tr><td colspan="5"><div class="empty-state">${account?'Nenhuma leitura sincronizada ainda.':'Nenhuma leitura nesta prévia.'}</div></td></tr>`}</tbody></table></div></section>`:''}
      ${kitchen?'':`<section class="card"><div class="card-heading card-heading-bar"><div><h2>Situação por unidade</h2></div><div class="card-tags" aria-label="Semáforo da carteira hoje">${window.BopraNotaDoDia.resumo(units,!account)}</div>${isAllowed('units')?'<button class="card-link" type="button" data-action="go:units">Ver todas as unidades →</button>':''}</div><div class="table-wrap"><table><thead><tr><th>UNIDADE</th><th>NOTA DO DIA</th><th>ÚLTIMO REGISTRO</th><th>ROTINAS</th><th>NCs</th><th>SITUAÇÃO</th></tr></thead><tbody>${unitRows||`<tr><td colspan="6"><div class="empty-state"><b>Nenhuma unidade cadastrada</b>${account?.canManageUnits?'Cadastre a primeira unidade para começar a registrar visitas, temperaturas e lotes.':'Peça ao administrador da organização para liberar uma unidade para o seu acesso.'}</div></td></tr>`}</tbody></table></div></section>`}</div>
`;
  }
  // Primeiros passos: aparece para a conta conectada até a operação ter o básico.
  function renderOnboarding(){
    if(!account)return '';
    const steps=[
      ['units','Cadastre a primeira unidade','Endereço, segmento e responsável técnico.',data.units.length>0],
      ['team','Cadastre a equipe','Cada pessoa com login, perfil e unidades próprios.',data.team.length>1],
      ['temperatures','Registre a primeira temperatura','Equipamento, leitura e faixa de referência.',inScope(data.temperatures).length>0],
      ['routines','Abra a primeira visita','Siga o checklist e registre o que foi observado.',inScope(data.routines).length>0]
    ].filter(([view])=>isAllowed(view));
    const done=steps.filter(step=>step[3]).length;
    if(!steps.length||done===steps.length)return '';
    return `<section class="card card-pad onboarding-card" aria-labelledby="onboarding-title"><div class="card-heading"><div><span class="card-kicker">Primeiros passos · ${done} de ${steps.length}</span><h2 id="onboarding-title">Deixe sua operação pronta em poucos minutos</h2></div><div class="onboarding-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${done}" aria-label="Primeiros passos concluídos"><i style="width:${Math.round(done/steps.length*100)}%"></i></div></div><ol class="onboarding-steps">${steps.map(([view,title,hint,ok])=>`<li class="${ok?'is-done':''}"><span aria-hidden="true">${ok?svgIcon('ok'):''}</span><div><b>${escapeHtml(title)}</b><small>${escapeHtml(hint)}</small></div>${ok?'<em>Concluído</em>':`<button class="card-link" type="button" data-action="go:${view}">Começar →</button>`}</li>`).join('')}</ol></section>`;
  }
  function routineRow(item){return `<tr><td>${escapeHtml(item.time)}</td><td><b>${escapeHtml(item.name)}</b><small>${Number.isInteger(item.total)?`${item.done} de ${item.total} itens registrados`:`${item.done||0} respostas registradas`}</small></td><td>${unitCell(item.unit)}</td><td>${escapeHtml(item.person)}</td><td>${pill(item.status)}${window.BopraModelosRegras?.seloDaRotina(item)||''}</td><td>${account&&item._recordId&&item.status!=='Programado'?`<button class="inline-link" type="button" data-action="visit-detail:${escapeHtml(item._recordId)}">${item.done>0?'Ver respostas →':'Abrir visita →'}</button>`:item.status==='Programado'?`<button class="inline-link" type="button" data-action="start-routine:${escapeHtml(item.name)}:${escapeHtml(item.unit)}">Iniciar check-in</button>`:'<span class="muted">—</span>'}</td></tr>`;}
  // Filtro de rotinas: vale para a lista inteira, não só para as linhas já desenhadas.
  const routineFilters={unit:'all',status:'all'};
  function filteredRoutines(){return inScope(data.routines).filter(item=>(routineFilters.unit==='all'||item.unit===routineFilters.unit)&&(routineFilters.status==='all'||item.status===routineFilters.status));}
  function routineTableBody(){const items=filteredRoutines();return items.slice(0,limiteDaLista('routines')).map(routineRow).join('')||(inScope(data.routines).length?'<tr><td colspan="6">Nenhum check-in neste filtro.</td></tr>':'<tr><td colspan="6">Nenhum check-in registrado ainda.</td></tr>');}
  function renderRoutines() {
    const visible=inScope(data.routines);const rows=routineTableBody();
    return `${pageHeader('EXECUÇÃO · REGISTROS DE CAMPO','Rotinas e check-ins','Acompanhe a execução, a unidade e a pessoa responsável.',canCreateCheckin()?button('Novo check-in','new-checkin'):'')}
      <div class="metrics-row">${metric('Programados hoje',String(visible.filter(i=>i.status==='Programado').length),account?'compromissos sincronizados':'na carteira demonstrativa','☷')}${metric('Concluídos',`${visible.filter(i=>i.status==='Concluído').length}`,account?'visitas encerradas':'registros desta prévia','✓')}${metric('Em andamento',`${visible.filter(i=>i.status==='Em andamento').length}`,'check-ins com respostas iniciadas','◷')}${metric(account?'Respostas':'Com evidência',account?String(visible.reduce((total,item)=>total+(item.done||0),0)):'3',account?'registradas em visitas':'foto ou comentário no exemplo','▧')}</div>
      ${rotinasManager.secao()}<section class="card card-pad"><div class="card-heading"><div><span class="card-kicker">${account?'Registros sincronizados':'Hoje · '+fullDate.format(today)}</span><h2>Rotinas da carteira</h2></div><span class="muted" style="font-size:9px">${account?'Dados recebidos do aplicativo':'Registros demonstrativos'}</span></div><div class="toolbar"><label class="field-label">Unidade<select data-filter="routine-unit"><option value="all">Todas as unidades</option>${scopedUnits().map(u=>`<option${routineFilters.unit===u.name?' selected':''}>${escapeHtml(u.name)}</option>`).join('')}</select></label><label class="field-label">Situação<select data-filter="routine-status"><option value="all">Todas</option>${['Programado','Em andamento','Concluído'].map(v=>`<option${routineFilters.status===v?' selected':''}>${v}</option>`).join('')}</select></label><span class="toolbar-note">${account?'Visitas sincronizadas do aplicativo':'48 itens no roteiro de boas práticas'}</span></div><div class="table-wrap"><table data-table="routines"><thead><tr><th>HORÁRIO</th><th>ROTINA</th><th>UNIDADE</th><th>RESPONSÁVEL</th><th>SITUAÇÃO</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${maisLinhas('routines',filteredRoutines().length)}</section>
      <section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">${account?'Consulta do checklist':'Sequência de evidência'}</span><h2>${account?'Respostas sincronizadas':'Do item avaliado ao relatório de visita'}</h2></div></div><div class="grid-three">${(account?[['01','Respostas','Cada item respondido mostra resultado, seção e observação.'],['02','Evidências','O portal informa quantos arquivos acompanham a resposta.'],['03','Arquivos','A consulta e o download dos anexos ainda são feitos no aplicativo.']]:[['01','Checklist','Resposta por item e seção'],['02','Apontamento','Foto, comentário ou temperatura'],['03','Encerramento','Resumo, comparação e assinatura']]).map(([n,t,d])=>`<div class="record-card"><div class="record-card-head"><span class="card-kicker">${account?'Visita':'Etapa '+n}</span>${account?'':`<span class="status-pill status-info">Fluxo previsto</span>`}</div><h2>${t}</h2><p>${d}${account?'':' · O aplicativo Android mantém o registro local quando está sem conexão.'}</p></div>`).join('')}</div></section>`;
  }
  function renderIssues() {
    const lanes=['Pendente','Em andamento','Em verificação','Concluída'];
    const issues=inScope(data.issues);
    return `${pageHeader('QUALIDADE · TRATAMENTO E EVIDÊNCIA','Não conformidades','Vincule um achado de visita à ação corretiva e à verificação de eficácia.',button('Registrar ocorrência','new-issue'))}

      <div class="metrics-row">${metric('Em aberto',String(issues.filter(i=>i.status!=='Concluída').length),account?'ocorrências sincronizadas':'ocorrências de exemplo','◇')}${metric('Prioridade alta',String(issues.filter(i=>i.severity==='Alta').length),'revisar antes do próximo turno','!')}${metric('Em verificação',String(issues.filter(i=>i.status==='Em verificação').length),'aguardando conferência','◎')}${metric('Concluídas',String(issues.filter(i=>i.status==='Concluída').length),account?'na carteira':'na prévia','✓')}</div>
      <div class="action-board">${lanes.map(status=>{const items=issues.filter(item=>item.status===status);return `<section class="action-lane"><div class="lane-title"><span>${status.toUpperCase()}</span><i>${items.length}</i></div>${items.map(item=>`<article class="issue-card"><div class="issue-card-top"><span>NC #${escapeHtml(item.id)} · ${escapeHtml(item.severity.toUpperCase())}</span>${pill(status)}</div><h3>${previaManager.gatilho('nc',String(item.id),escapeHtml(item.title))}</h3><p>${escapeHtml(item.section)} · ${formatDate(item.date)}</p><div class="issue-card-bottom"><span>${escapeHtml(item.unit)}</span>${account&&item._recordId?`<button type="button" data-action="action-transition:${escapeHtml(item._recordId)}">${item.status==='Concluída'?'Ver plano de ação':'Acompanhar plano →'}</button>`:`<button type="button" data-action="inspect-issue:${escapeHtml(item.id)}">Acompanhar →</button>`}</div></article>`).join('')||'<div class="empty-state">Nenhuma ocorrência nesta etapa.</div>'}</section>`}).join('')}</div>`;
  }
  function renderActions() {
    const actions=inScope(data.actions);
    const statuses=['Pendente','Em andamento','Em verificação','Concluída'];
    return `${pageHeader('QUALIDADE · PLANO DE AÇÃO','Plano de ação',account?'Atribua a ação corretiva à ocorrência, registre a execução e peça a verificação de eficácia.':'Atribua responsável e prazo. Registre execução e confira a eficácia.',button('Nova ação','new-action'))}
      <div class="metrics-row">${metric('Pendentes',String(actions.filter(i=>i.status==='Pendente').length),'precisam de encaminhamento','!')}${metric('Em andamento',String(actions.filter(i=>i.status==='Em andamento').length),'com responsável definido','◷')}${metric('Em verificação',String(actions.filter(i=>i.status==='Em verificação').length),'aguardam checagem de eficácia','◎')}${metric('Concluídas',String(actions.filter(i=>i.status==='Concluída').length),account?'na carteira':'na prévia','✓')}</div>
      <div class="toolbar"><label class="field-label">Unidade<select data-filter="action-unit"><option value="all">Todas as unidades</option>${scopedUnits().map(u=>`<option>${escapeHtml(u.name)}</option>`).join('')}</select></label><label class="field-label">Situação<select data-filter="action-status"><option value="all">Todas</option>${statuses.map(s=>`<option>${s}</option>`).join('')}</select></label><span class="toolbar-note">${account?'Etapas vinculadas a NCs sincronizadas':'Cada ação desta prévia pode ser editada neste navegador'}</span></div>
      <section class="card"><div class="table-wrap"><table data-table="actions"><thead><tr><th>${account?'REFERÊNCIA NC':'REFERÊNCIA'}</th><th>AÇÃO CORRETIVA</th><th>UNIDADE</th><th>RESPONSÁVEL</th><th>PRAZO</th><th>SITUAÇÃO</th><th></th></tr></thead><tbody>${actions.length?'':'<tr><td colspan="7">Nenhuma ação corretiva registrada. As ações nascem das não conformidades.</td></tr>'}${actions.map(a=>`<tr data-row-status="${escapeHtml(a.status)}" data-row-unit="${escapeHtml(a.unit)}"><td><b>${escapeHtml(a.source)}</b><small>${escapeHtml(a.issueTitle||'')}</small></td><td><b>${escapeHtml(a.title)}</b>${account?window.BopraPlano5W2H?.linhaCurta(a)||'':''}${account&&a._execution?`<small>Execução: ${escapeHtml(a._execution)}</small>`:''}${account&&a._verification?`<small>Verificação: ${escapeHtml(a._verification)}</small>`:''}</td><td>${unitCell(a.unit)}</td><td>${escapeHtml(a.person)}</td><td>${formatDate(a.due)}</td><td>${account?pill(a.status):`<select class="row-status" data-action-status="${escapeHtml(a.id)}" aria-label="Atualizar etapa de ${escapeHtml(a.title)}">${statusOptions(a.status,statuses)}</select>`}</td><td>${account&&a._recordId?`<button class="inline-link" type="button" data-action="action-transition:${escapeHtml(a._recordId)}">${a.status==='Concluída'?'Detalhes':'Atualizar →'}</button>`:account?'—':`<button class="inline-link" type="button" data-action="verify-action:${escapeHtml(a.id)}">Registrar →</button>`}</td></tr>`).join('')}</tbody></table></div></section>
      ${account?'':'<p class="muted" style="font-size:8px;margin:10px 2px">A alteração de etapa é local à demonstração e não substitui a trilha de auditoria de um ambiente real.</p>'}`;
  }
  function renderAgenda() {
    const appointments=inScope(appointmentRows());
    const rows=appointments.map(item=>`<tr><td><b>${formatDate(item.date)}</b><small>${escapeHtml(item.time)} · ${escapeHtml(item.type)}</small></td><td><b>${escapeHtml(item.title)}</b>${item.duration?`<small>${escapeHtml(String(item.duration))} minutos</small>`:''}</td><td>${unitCell(item.unit)}</td><td>${escapeHtml(item.person)}</td><td>${pill(item.status||(item.date<isoToday?'Concluído':'Programado'))}</td><td><button class="inline-link" type="button" data-action="edit-appointment:${escapeHtml(item.id)}">Detalhes →</button></td></tr>`).join('');
    return `${pageHeader('PLANEJAMENTO · COMPROMISSOS','Agenda','Organize visitas, rotinas e retornos por unidade e responsável.',button('Novo compromisso','new-appointment'))}
      <div class="metrics-row">${metric('Hoje',String(appointments.filter(a=>a.date===isoToday).length),account?'compromissos sincronizados':'compromissos na prévia','▦')}${metric('Esta semana',String(appointments.filter(a=>{const d=new Date(`${a.date}T12:00:00`);return (d-today)/86400000<7&&(d-today)/86400000>=0}).length),account?'na agenda carregada':'na agenda demonstrativa','◷')}${metric('Retornos',String(appointments.filter(a=>a.type==='Retorno').length),'vinculados a ações ou visitas','↗')}${account?metric('Lembretes','—','notificações não conectadas ao portal','⏱'):metric('Lembretes','30 min','antes do compromisso · referência','⏱')}</div>
      <section class="card card-pad"><div class="card-heading"><div><span class="card-kicker">Próximos compromissos</span><h2>Agenda da carteira</h2></div></div><div class="toolbar"><label class="field-label">Unidade<select data-filter="agenda-unit"><option value="all">Todas as unidades</option>${scopedUnits().map(u=>`<option>${escapeHtml(u.name)}</option>`).join('')}</select></label><label class="field-label">Tipo<select data-filter="agenda-type"><option value="all">Todos os tipos</option>${['Rotina','Visita','Retorno','Revisão','Visita técnica','Reinspeção','Treinamento','Implantação'].map(v=>`<option>${v}</option>`).join('')}</select></label></div><div class="table-wrap"><table data-table="agenda"><thead><tr><th>DATA</th><th>COMPROMISSO</th><th>UNIDADE</th><th>RESPONSÁVEL</th><th>SITUAÇÃO</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="6">Nenhum compromisso agendado.</td></tr>'}</tbody></table></div></section>`;
  }
  function accountReportData(){
    const unitFilter=reportFilters.unit,rangeFilter=reportFilters.range,modelFilter=reportFilters.model;
    const firstDay=new Date(today.getFullYear(),today.getMonth(),1);
    const days=rangeFilter==='Últimos 7 dias'?6:rangeFilter==='Últimos 30 dias'?29:null;
    if(days!==null)firstDay.setDate(today.getDate()-days);
    const from=toLocalIso(firstDay),to=isoToday;
    const matchesDate=item=>Boolean(item._date&&item._date>=from&&item._date<=to);
    const periodVisits=inScope(data.routines).filter(item=>matchesDate(item)&&(unitFilter==='all'||item.unit===unitFilter));
    const visits=periodVisits.filter(item=>modelFilter==='all'||item.name===modelFilter);
    const visitIds=new Set(visits.map(item=>item._recordId).filter(Boolean));
    const issues=inScope(data.issues).filter(item=>matchesDate(item)&&(unitFilter==='all'||item.unit===unitFilter)&&(modelFilter==='all'||visitIds.has(item._visitId)));
    const units=scopedUnits().filter(unit=>unitFilter==='all'||unit.name===unitFilter).map(unit=>{
      const unitVisits=visits.filter(item=>item.unit===unit.name);
      const scores=unitVisits.filter(item=>item.status==='Concluído'&&Number.isFinite(item.score)).map(item=>item.score);
      const unitIssues=issues.filter(item=>item.unit===unit.name);
      const answerCounts=new Map();
      for(const visit of unitVisits)for(const answer of visit.answers||[])if(answer.response==='Não conforme'){const key=answer.itemId||answer.itemTitle;answerCounts.set(key,(answerCounts.get(key)||0)+1);}
      const recurring=[...answerCounts.values()].filter(count=>count>1).length;
      const openIssues=unitIssues.filter(item=>item.status!=='Concluída').length;
      return {name:unit.name,visits:unitVisits.length,completed:unitVisits.filter(item=>item.status==='Concluído').length,score:scores.length?Math.round(scores.reduce((sum,value)=>sum+value,0)/scores.length):null,recurring,openIssues,status:openIssues?'Atenção':unitVisits.length?'Em dia':'Sem classificação'};
    });
    return {from,to,range:rangeFilter,unit:unitFilter,model:modelFilter,visits,issues,units};
  }
  // Documentos dos relatórios (PDF e impressão): o mesmo recorte que a tela mostra.
  const REPORT_DOCS=[
    ['resumo','Relatório da unidade','Indicadores, situação por unidade, não conformidades em aberto e temperaturas fora da faixa.'],
    ['temperaturas','Registro de temperaturas','Planilha por equipamento e turno, com leitura, faixa, responsável e horário.'],
    ['acoes','Plano de ação e não conformidades','Cada ocorrência com responsável, prazo, situação e verificação da eficácia.'],
    ['lotes','Validades e lotes','Lotes com preparo, validade, responsável e situação; baixas registradas.']
  ];
  function reportDocument(type){
    const now=new Date(),person=currentPerson();
    const unitLabel=activeUnitId==='all'?'Todas as unidades autorizadas':(data.units.find(unit=>unit.id===activeUnitId)?.name||'Unidade');
    const report=account?accountReportData():null;
    const period=account?`${report.range} (${formatDate(report.from)} a ${formatDate(report.to)})`:'Dados fictícios da prévia';
    const base={organizacao:account?(account.organization?.nome||account.organization?.name||'Organização'):'Consultoria Nutri+ (prévia)',
      emitidoEm:now.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}),emitidoPor:person?.name||'',
      cabecalho:[['Organização',account?(account.organization?.nome||account.organization?.name||'Organização'):'Consultoria Nutri+ (prévia)'],['Unidade',unitLabel],['Período',period]]};
    const degrees=value=>Number.isFinite(value)?`${umaCasa.format(value)} °C`:'—';
    const temperatures=account?filteredTemperatures():inScope(data.temperatures);
    const tempRow=t=>({celulas:[t.date?formatDate(t.date):'',t.time||'',t.equipment||'',t.unit||'',degrees(t.value),t.person||'',t.status||'',t.correction?'Ação registrada':(t.status==='Acompanhar'?'Sem ação':'—')],destaque:t.status==='Acompanhar'});
    const tempCols=[{titulo:'Data',largura:1.1},{titulo:'Hora',largura:.7},{titulo:'Equipamento',largura:1.8},{titulo:'Unidade',largura:1.6},{titulo:'Leitura',largura:.9},{titulo:'Responsável',largura:1.5},{titulo:'Resultado',largura:1.2},{titulo:'Ação corretiva',largura:1.1}];
    const issues=inScope(data.issues),actions=inScope(data.actions),lots=inScope(data.lots),disposals=inScope(data.disposals||[]);
    if(type==='temperaturas')return {...base,tipo:'temperaturas',titulo:'Registro de temperaturas',subtitulo:'Leituras por equipamento e turno',secoes:[{titulo:`Leituras (${temperatures.length})`,nota:'Leituras fora da faixa cadastrada aparecem destacadas; a ação corretiva é registrada no aplicativo ou no portal.',colunas:tempCols,linhas:temperatures.map(tempRow),colunaDestaque:4,vazio:'Nenhuma medição no recorte.'}]};
    if(type==='acoes')return {...base,tipo:'plano-de-acao',titulo:'Plano de ação e não conformidades',subtitulo:'Ocorrências e ações corretivas',secoes:[
      {titulo:`Não conformidades (${issues.length})`,colunas:[{titulo:'NC',largura:.6},{titulo:'Descrição',largura:3},{titulo:'Unidade',largura:1.5},{titulo:'Seção',largura:1.2},{titulo:'Gravidade',largura:.9},{titulo:'Data',largura:1},{titulo:'Situação',largura:1.2}],
        linhas:issues.map(i=>({celulas:[`#${i.id}`,i.title,i.unit,i.section,i.severity,i.date?formatDate(i.date):'',i.status],destaque:i.severity==='Alta'&&i.status!=='Concluída'})),colunaDestaque:4,vazio:'Nenhuma ocorrência registrada.'},
      {titulo:`Ações corretivas (${actions.length})`,colunas:[{titulo:'Ação',largura:3},{titulo:'Unidade',largura:1.5},{titulo:'Responsável',largura:1.5},{titulo:'Prazo',largura:1},{titulo:'Situação',largura:1.2},{titulo:'Origem',largura:1}],
        linhas:actions.map(a=>({celulas:[a.title,a.unit,a.person,a.due?formatDate(a.due):'',a.status,a.source||''],destaque:a.status!=='Concluída'&&a.due&&a.due<toLocalIso(today)})),colunaDestaque:3,vazio:'Nenhuma ação registrada.'}]};
    if(type==='lotes')return {...base,tipo:'validades',titulo:'Validades e lotes',subtitulo:'Lotes e baixas',secoes:[
      {titulo:`Lotes (${lots.length})`,colunas:[{titulo:'Lote',largura:1},{titulo:'Produto',largura:2},{titulo:'Unidade',largura:1.5},{titulo:'Preparo',largura:1},{titulo:'Validade',largura:1},{titulo:'Responsável',largura:1.4},{titulo:'Situação',largura:1.2}],
        linhas:lots.map(l=>({celulas:[l.id,l.product,l.unit,l.prepared?formatDate(l.prepared):'',l.expires?formatDate(l.expires):'',l.owner,l.status],destaque:l.status==='Vencido'})),colunaDestaque:6,vazio:'Nenhum lote no recorte.'},
      {titulo:`Baixas (${disposals.length})`,colunas:[{titulo:'Produto',largura:2},{titulo:'Lote',largura:1},{titulo:'Motivo',largura:1.6},{titulo:'Responsável',largura:1.4},{titulo:'Data',largura:1}],
        linhas:disposals.map(d=>[d.product,d.lot,d.reason,d.person,d.date?formatDate(d.date):'']),vazio:'Nenhuma baixa registrada.'}]};
    const units=account?report.units.map(u=>[u.name,`${u.visits} (${u.completed} concluídas)`,Number.isFinite(u.score)?`${u.score}%`:'—',String(u.recurring),String(u.openIssues),u.status]):scopedUnits().map(u=>[u.name,'—',Number.isFinite(u.score)?`${u.score}%`:'—','—',String(u.issues??'—'),u.status]);
    const out=temperatures.filter(t=>t.status==='Acompanhar');
    return {...base,tipo:'resumo',titulo:'Relatório da unidade',subtitulo:'Resumo de boas práticas',secoes:[
      {titulo:'Indicadores',colunas:[{titulo:'Indicador',largura:3},{titulo:'Valor',largura:1}],linhas:[
        ['Unidades no recorte',String(units.length)],['Não conformidades em aberto',String(issues.filter(i=>i.status!=='Concluída').length)],['Ações corretivas pendentes',String(actions.filter(a=>a.status!=='Concluída').length)],
        ['Temperaturas fora da faixa',String(out.length)],['Lotes vencidos',String(lots.filter(l=>l.status==='Vencido').length)]]},
      {titulo:'Situação por unidade',colunas:[{titulo:'Unidade',largura:2},{titulo:'Visitas',largura:1.3},{titulo:'Conformidade',largura:1},{titulo:'Itens recorrentes',largura:1},{titulo:'NCs abertas',largura:.9},{titulo:'Situação',largura:1.1}],linhas:units,vazio:'Sem unidades no recorte.'},
      {titulo:'Não conformidades em aberto',colunas:[{titulo:'NC',largura:.6},{titulo:'Descrição',largura:3},{titulo:'Unidade',largura:1.5},{titulo:'Gravidade',largura:.9},{titulo:'Situação',largura:1.2}],linhas:issues.filter(i=>i.status!=='Concluída').map(i=>[`#${i.id}`,i.title,i.unit,i.severity,i.status]),vazio:'Nenhuma não conformidade em aberto.'},
      {titulo:'Temperaturas fora da faixa',colunas:tempCols,linhas:out.map(tempRow),colunaDestaque:4,vazio:'Nenhuma leitura fora da faixa no recorte.'},
      ...(account?window.BopraModelosRegras?.secoesDoRelatorio(report.visits)||[]:[])]};
  }
  function reportDocsCard(){
    return `<section class="card card-pad report-docs" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">PDF e impressão</span><h2>Documentos para a fiscalização</h2></div></div><div class="row-list">${REPORT_DOCS.map(([id,title,text])=>`<div class="list-row report-doc" data-report-doc="${id}"><i class="list-icon">${svgIcon('documento')}</i><div><b>${escapeHtml(title)}</b><small>${escapeHtml(text)}</small></div><div class="report-doc-actions">${button('Baixar PDF',`report-pdf:${id}`)}${button('Imprimir',`report-print:${id}`,true)}</div></div>`).join('')}</div><p class="dialog-hint" style="margin-top:10px">O documento usa a unidade e o período selecionados nesta conta e é gerado no seu navegador.</p></section>${exportManager.renderCard()}`;
  }
  function renderReports() {
    const units=scopedUnits();
    if(account){
      const report=accountReportData(),models=[...new Set(inScope(data.routines).map(item=>item.name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
      const scores=report.visits.filter(item=>item.status==='Concluído'&&Number.isFinite(item.score)).map(item=>item.score);
      const average=scores.length?Math.round(scores.reduce((sum,value)=>sum+value,0)/scores.length):null;
      const openIssues=report.issues.filter(item=>item.status!=='Concluída').length;
      const rows=report.units.map(unit=>`<tr data-report-unit="${escapeHtml(unit.name)}"><td>${unitCell(unit.name)}<small>${unit.visits} visita${unit.visits===1?'':'s'} · ${unit.completed} concluída${unit.completed===1?'':'s'}</small></td><td>${Number.isFinite(unit.score)?`${unit.score}%`:'—'}</td><td>${unit.recurring}</td><td>${unit.openIssues}</td><td>${pill(unit.status)}</td></tr>`).join('')||'<tr><td colspan="5"><p class="empty-state">Sem registros para os filtros selecionados.</p></td></tr>';
      const weeks=[];const currentMonday=new Date(today);currentMonday.setDate(today.getDate()-((today.getDay()+6)%7));
      for(let offset=5;offset>=0;offset--){const start=new Date(currentMonday);start.setDate(currentMonday.getDate()-offset*7);const key=toLocalIso(start),end=new Date(start);end.setDate(start.getDate()+6);const endKey=toLocalIso(end);const values=report.visits.filter(item=>item._date>=key&&item._date<=endKey&&item.status==='Concluído'&&Number.isFinite(item.score)).map(item=>item.score);weeks.push({key,score:values.length?Math.round(values.reduce((sum,value)=>sum+value,0)/values.length):null});}
      const chart=weeks.some(week=>Number.isFinite(week.score))?weeks.map((week,index)=>`<div class="chart-column ${index===weeks.length-1?'active':''}" title="${escapeHtml(formatDate(week.key))}: ${Number.isFinite(week.score)?`${week.score}%`:'sem notas'}"><div class="bar-track"><i style="height:${week.score||0}%"></i></div><small>${escapeHtml(formatDate(week.key))}</small></div>`).join(''):'<p class="empty-state">Não há notas de visitas concluídas neste período.</p>';
      return `${pageHeader('ANÁLISE · DADOS PARA DECISÃO','Relatórios','Compare visitas, conformidade e não conformidades com o escopo autorizado da conta.',button('Exportar resumo CSV','export:report',true))}
        <div class="toolbar"><label class="field-label">Unidade<select data-filter="report-unit"><option value="all" ${report.unit==='all'?'selected':''}>Todas as unidades</option>${units.map(unit=>`<option value="${escapeHtml(unit.name)}" ${report.unit===unit.name?'selected':''}>${escapeHtml(unit.name)}</option>`).join('')}</select></label><label class="field-label">Período<select data-filter="report-range">${['Últimos 30 dias','Últimos 7 dias','Este mês'].map(range=>`<option ${report.range===range?'selected':''}>${range}</option>`).join('')}</select></label><label class="field-label">Modelo<select data-filter="report-model"><option value="all" ${report.model==='all'?'selected':''}>Todos os modelos</option>${models.map(model=>`<option value="${escapeHtml(model)}" ${report.model===model?'selected':''}>${escapeHtml(model)}</option>`).join('')}</select></label><span class="toolbar-note">${formatDate(report.from)} a ${formatDate(report.to)} · dados sincronizados</span></div>
        <div class="grid-two"><section class="card card-pad"><div class="card-heading"><div><span class="card-kicker">Conformidade</span><h2>Evolução das visitas</h2></div><span class="status-pill status-info">${report.visits.length} no recorte</span></div><div class="trend-chart">${chart}</div><div class="legend"><i></i> Média das notas em visitas concluídas</div></section><div class="stack">${metric('Visitas no período',String(report.visits.length),`${report.visits.filter(item=>item.status==='Concluído').length} concluídas`,'☷')}${metric('Conformidade média',average===null?'—':`${average}%`,scores.length?'visitas concluídas com nota':'sem nota no recorte','✓')}${metric('NCs em aberto',String(openIssues),'dentro dos filtros de unidade e período','◇')}${metric('Itens recorrentes',String(report.units.reduce((sum,unit)=>sum+unit.recurring,0)),'mesmo item apontado mais de uma vez','↻')}</div></div>
        <section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Por unidade</span><h2>Acompanhamento e reincidências</h2></div></div><div class="table-wrap"><table data-table="reports"><thead><tr><th>UNIDADE</th><th>CONFORMIDADE</th><th>ITENS RECORRENTES</th><th>NCs ABERTAS</th><th>SITUAÇÃO</th></tr></thead><tbody>${rows}</tbody></table></div><p class="dialog-hint" style="margin-top:10px">Contagem de itens do checklist marcados como “Não conforme” em mais de uma visita da janela selecionada.</p></section>${window.BopraModelosRegras?.cartaoDoRelatorio(report.visits)||''}${reportDocsCard()}`;
    }
    const rows=units.map(unit=>`<tr data-report-unit="${escapeHtml(unit.name)}"><td>${unitCell(unit.name)}</td><td>${Number.isFinite(unit.score)?`${unit.score}%`:'—'}</td><td>—</td><td>${unit.issues}</td><td>${pill(unit.status)}</td></tr>`).join('');
    const bars=[69,74,72,78,79,82].map((value,index)=>`<div class="chart-column ${index===5?'active':''}"><div class="bar-track"><i style="height:${value}%"></i></div><small>S${index+1}</small></div>`).join('');
    return `${pageHeader('ANÁLISE · DADOS PARA DECISÃO','Relatórios','Compare a execução das rotinas e localize os registros que sustentam cada resultado.',button('Exportar resumo CSV','export:report',true))}
      <div class="toolbar"><label class="field-label">Unidade<select data-filter="report-unit"><option value="all">Todas as unidades</option>${units.map(u=>`<option>${escapeHtml(u.name)}</option>`).join('')}</select></label><label class="field-label">Período<select data-filter="report-range"><option>Últimos 30 dias</option><option>Últimos 7 dias</option><option>Este mês</option></select></label><label class="field-label">Modelo<select data-filter="report-model"><option value="all">Todos os modelos</option>${data.models.filter(m=>m.type==='Checklist').map(m=>`<option>${escapeHtml(m.name)}</option>`).join('')}</select></label><span class="toolbar-note">Indicadores desta tela são dados ilustrativos</span></div>
      <div class="grid-two"><section class="card card-pad"><div class="card-heading"><div><span class="card-kicker">Conformidade</span><h2>Evolução da carteira</h2></div><span class="status-pill status-info">${new Date().toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</span></div><div class="trend-chart">${bars}</div><div class="legend"><i></i> Índice demonstrativo de conclusão</div></section><div class="stack">${metric('Conclusão das rotinas','82%','no período selecionado','✓','+5 pts')}${metric('Visitas registradas','47','em todas as unidades','☷')}${metric('Ações com desfecho','8','no período demonstrativo','◎')}</div></div>
      <section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Por unidade</span><h2>Acompanhamento demonstrativo</h2></div></div><div class="table-wrap"><table data-table="reports"><thead><tr><th>UNIDADE</th><th>CONFORMIDADE</th><th>REINCIDÊNCIAS</th><th>NCs ABERTAS</th><th>SITUAÇÃO</th></tr></thead><tbody>${rows}</tbody></table></div></section>
      ${reportDocsCard()}
      <p class="muted" style="font-size:8px;margin:10px 2px">A prévia não lê dados de clientes nem gera um dossiê oficial de conformidade.</p>`;
  }
  function renderUnits() {
    const units=scopedUnits();
    return `${pageHeader('CARTEIRA · CONTEXTO DA OPERAÇÃO','Unidades','Entre no contexto certo antes de consultar rotina, visita ou registro de lote.',button('Nova unidade','new-unit')+button('Gerenciar equipe','go:team',true))}
      <div class="toolbar"><label class="field-label">Buscar unidade<input type="search" data-filter="unit-search" placeholder="Nome ou município"></label><label class="field-label">Situação<select data-filter="unit-status"><option value="all">Todas</option>${['Em dia','Atenção','Em revisão','Sem classificação'].map(v=>`<option>${v}</option>`).join('')}</select></label><span class="toolbar-note">${units.length} ${account?'unidades disponíveis para sua conta':'unidades nesta prévia'}</span></div>
      <div class="record-grid">${units.map(unit=>`<article class="record-card" data-unit-card="${escapeHtml(`${unit.name} ${unit.city}`)}" data-status="${escapeHtml(unit.status)}"><div class="record-card-head"><span class="unit-monogram ${unit.status==='Em dia'?'ok':unit.status==='Atenção'?'warm':''}">${escapeHtml(initials(unit.name))}</span>${pill(unit.status)}</div><h2>${escapeHtml(unit.name)}</h2><p>${escapeHtml(unit.city)}</p><div class="record-facts"><span>Conformidade<b>${Number.isFinite(unit.score)?`${unit.score}%`:'—'}</b></span><span>Rotinas<b>${escapeHtml(unit.routines)}</b></span><span>NCs abertas<b>${unit.issues}</b></span></div><div class="record-card-foot"><span>Último registro: ${escapeHtml(unit.last)}</span>${account?.canManageUnits?`<button class="inline-link" type="button" data-action="edit-unit:${escapeHtml(unit.id)}">Editar cadastro</button>`:''}<button class="inline-link" type="button" data-action="${account?`open-unit:${escapeHtml(unit.id)}`:'go:routines'}">Abrir unidade →</button></div></article>`).join('')}</div><p class="empty-state" id="unit-empty" hidden><b>Nenhuma unidade encontrada</b>Ajuste a busca ou o filtro de situação.</p>`;
  }
  // O código do lote pode repetir entre unidades; o id do registro, não. A prévia só tem o código.
  function lotKey(lot){return lot._recordId||lot.id;}
  // Índices montados uma vez por render: com dezenas de milhares de lotes, procurar o lote de cada botão
  // (ou o equipamento de cada leitura) com find() fazia a tela crescer ao quadrado.
  const indices={lots:null,lotsSource:null,equipment:null,equipmentSource:null};
  // O primeiro registro de cada chave vale, como no find() de antes.
  const primeiroPorChave=(items,key)=>{const map=new Map();for(const item of items||[]){const k=key(item);if(!map.has(k))map.set(k,item);}return map;};
  function indexar(){indices.lots=primeiroPorChave(data.lots,lotKey);indices.lotsSource=data.lots;indices.equipment=primeiroPorChave(data.equipment,item=>item.id);indices.equipmentSource=data.equipment;}
  // Descongelamento: do lote congelado nasce um lote novo, EM DESCONGELAMENTO, com etiqueta própria.
  // A validade conta do início do descongelamento pela regra DESCONGELAMENTO do produto; sem regra,
  // vale a sugestão de implantação do núcleo (24 h, RegraDeValidade.SUGESTAO_POR_CONSERVACAO), marcada como sugerida.
  function podeDescongelar(lot){return Boolean(account&&lot&&lot._conservacao==='CONGELADO'&&lot.status!=='Baixado'&&lot._recordId&&lot._produtoId&&account.writeUnitsByModule?.validades?.includes(lot._unitId));}
  function regraDeDescongelamento(lot){
    const r=(data.products||[]).find(p=>p._recordId===lot._produtoId)?._regras?.DESCONGELAMENTO;const q=Number(r?.quantidade);
    return Number.isInteger(q)&&q>0&&['HORAS','DIAS'].includes(String(r.unidade).toUpperCase())?{quantidade:q,unidade:String(r.unidade).toUpperCase(),sugerida:false}:{quantidade:24,unidade:'HORAS',sugerida:true};
  }
  function agoraNaUnidade(fuso){
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:fuso||'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour==='24'?'00':p.hour}:${p.minute}`;
  }
  function somarPrazo(isoLocal,regra){const passo=regra.unidade==='HORAS'?3600e3:86400e3;return new Date(Date.parse(`${isoLocal}:00Z`)+regra.quantidade*passo).toISOString().slice(0,16);}
  const dataHoraBr=iso=>`${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)} · ${iso.slice(11,16)}`;
  function lotByKey(key){if(indices.lotsSource!==data.lots)indexar();return indices.lots.get(key);}
  function equipmentById(id){if(indices.equipmentSource!==data.equipment)indexar();return indices.equipment.get(id);}
  // Listas longas (temperaturas, lotes, rotinas e pendências): 100 linhas por vez e "Mostrar mais".
  // Quem tem até 100 registros vê a lista inteira, sem botão.
  const LINHAS_POR_VEZ=100;
  const linhasVisiveis={};
  const limiteDaLista=key=>linhasVisiveis[key]||LINHAS_POR_VEZ;
  function reiniciarListas(){for(const key of Object.keys(linhasVisiveis))delete linhasVisiveis[key];}
  const numeroInteiro=value=>Number(value).toLocaleString('pt-BR');
  function maisLinhas(key,total,{carregarMais=false}={}){
    const shown=Math.min(limiteDaLista(key),total);
    // Todas as linhas carregadas já aparecem, mas o histórico do servidor tem mais páginas.
    if(total<=shown&&carregarMais)return `<div class="list-more" data-list-more="${key}"><span>Mostrando ${numeroInteiro(shown)} medições do período</span><button class="button button-secondary" type="button" data-action="history-more:${key}">Carregar mais</button></div>`;
    if(total<=shown)return `<div class="list-more" data-list-more="${key}" hidden></div>`;
    return `<div class="list-more" data-list-more="${key}"><span>Mostrando ${numeroInteiro(shown)} de ${numeroInteiro(total)}</span><button class="button button-secondary" type="button" data-action="show-more:${key}">Mostrar mais</button></div>`;
  }
  function validityOriginText(origin){return ({ORIGEM_INDISPONIVEL:'Data informada · origem da regra indisponível',REGRA_REGISTRADA:'Regra registrada no lote',REGRA_SUGERIDA:'Sugestão registrada · revisar com responsável'})[origin]||'Origem da regra indisponível';}
  // Reimpressão em lote (proposta aprovada em 04/11/2026): marcar vários lotes e gerar as etiquetas de uma vez.
  const lotesMarcados=new Set();
  let categoriaDosLotes='todas';
  function categoriaDoLote(lot){return (data.products||[]).find(p=>p._recordId&&p._recordId===lot._produtoId)?.category||'';}
  function lotesVisiveis(){const lots=inScope(data.lots);return categoriaDosLotes==='todas'?lots:lots.filter(l=>categoriaDoLote(l)===categoriaDosLotes);}
  function podeMarcarLote(lot){return Boolean(account&&scriptsProntos.has('etiquetas')&&labelsManager.pode(lot));}
  function barraDeLotes(){const n=[...lotesMarcados].filter(k=>lotByKey(k)).length;return `<div class="lotes-barra" data-lotes-barra ${n?'':'hidden'} role="region" aria-label="Lotes selecionados"><b>${n===1?'1 lote selecionado':`${n} lotes selecionados`}</b>${button('Reimprimir etiquetas','reprint-lots')}<button class="inline-link" type="button" data-action="clear-lot-selection">Limpar seleção</button></div>`;}
  // Um ouvinte só, no documento: a tabela é redesenhada a cada filtro e "mostrar mais".
  document.addEventListener('change',event=>{const marca=event.target.closest?.('[data-lot-select]');if(!marca)return;if(marca.checked)lotesMarcados.add(marca.dataset.lotSelect);else lotesMarcados.delete(marca.dataset.lotSelect);atualizarBarraDeLotes();});
  function atualizarBarraDeLotes(){const atual=document.querySelector('[data-lotes-barra]');if(atual){atual.outerHTML=barraDeLotes();applyAccountGuards(document.getElementById('view-root'));}}
  function lotRow(lot){return `<tr>${account?`<td>${podeMarcarLote(lot)?`<input type="checkbox" class="lote-marca" data-lot-select="${escapeHtml(lotKey(lot))}" ${lotesMarcados.has(lotKey(lot))?'checked':''} aria-label="Selecionar o lote ${escapeHtml(lot.id)}">`:''}</td>`:''}<td class="cell-mono">${escapeHtml(lot.id)}</td><td><b>${previaManager.gatilho('lote',lotKey(lot),escapeHtml(lot.product))}</b></td><td>${unitCell(lot.unit)}</td><td>${formatDate(lot.prepared)}</td><td>${formatDate(lot.expires)}${account?`<small>${escapeHtml(validityOriginText(lot.validityOrigin))}</small>`:''}</td><td>${escapeHtml(lot.owner)}</td><td>${pill(lot.status)}</td><td>${labelsManager.pode(lot)?`<button class="inline-link" type="button" data-action="label-lot:${escapeHtml(lotKey(lot))}">Etiqueta (PDF)</button> `:''}${podeDescongelar(lot)?`<button class="inline-link" type="button" data-action="thaw-lot:${escapeHtml(lotKey(lot))}">Descongelar</button> `:''}${isAllowed('recall')?`<button class="inline-link" type="button" data-action="recall-lot:${escapeHtml(lotKey(lot))}">Rastrear</button> `:''}${lot.status!=='Baixado'?`<button class="inline-link" type="button" data-action="dispose-lot:${escapeHtml(lotKey(lot))}">Dar baixa →</button>`:'<span class="muted">—</span>'}</td></tr>`;}
  function renderLots() {
    const todos=inScope(data.lots),lots=lotesVisiveis(),disposals=inScope(data.disposals);
    const categorias=[...new Set(todos.map(categoriaDoLote).filter(c=>c&&c!=='Produto'))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    if(categoriaDosLotes!=='todas'&&!categorias.includes(categoriaDosLotes))categoriaDosLotes='todas';
    const chips=categorias.length?`<div class="et-filtros" role="group" aria-label="Filtrar lotes por categoria" style="margin-bottom:12px">${[['todas','Todas as categorias'],...categorias.map(c=>[c,c])].map(([v,r])=>`<button type="button" class="et-chip" data-action="lot-category:${escapeHtml(v)}" aria-pressed="${v===categoriaDosLotes}">${escapeHtml(r)}</button>`).join('')}</div>`:'';
    const losses=disposals.filter(item=>item.isLoss),valued=losses.filter(item=>Number.isFinite(item.cost));
    return `${pageHeader('PRODUÇÃO · CONTROLE DE LOTES','Validades e lotes','Consulte o semáforo, identifique o preparo e registre uma baixa com motivo.',button('Novo lote','new-lot')+button('Registrar perda','new-disposal',true)+(isAllowed('recall')?button('Recolhimento','go:recall',true):''))}
      <div class="metrics-row">${metric('Vencidos',String(lots.filter(l=>l.status==='Vencido').length),'não liberar para uso','!')}${metric('Vencem hoje',String(lots.filter(l=>l.status==='Vence hoje').length),'acompanhar antes do fim do turno','◷')}${metric('Vencem em breve',String(lots.filter(l=>l.status==='Vence em 1 dia').length),account?'lotes sincronizados':'janela de alerta da demonstração','↗')}${metric('No prazo',String(lots.filter(l=>l.status==='No prazo').length),account?'lotes sincronizados':'lotes na prévia','✓')}</div>
      <div class="callout" style="margin-bottom:13px">Lote vencido não pode ser usado. Registre a baixa com o motivo.</div>
      ${chips}<section class="card"><div class="table-wrap"><table data-list="lots"><thead><tr>${account?'<th><span class="sr-only">Selecionar</span></th>':''}<th>LOTE</th><th>PRODUTO</th><th>UNIDADE</th><th>PREPARO</th><th>VALIDADE</th><th>RESPONSÁVEL</th><th>SITUAÇÃO</th><th></th></tr></thead><tbody>${lots.slice(0,limiteDaLista('lots')).map(lotRow).join('')}</tbody></table></div>${maisLinhas('lots',lots.length)}</section>${account?barraDeLotes():''}
      ${account?`<div class="metrics-row">${metric('Descartes',String(losses.length),'baixas classificadas como perda','↓')}${metric('Outras baixas',String(disposals.length-losses.length),'consumo, transferência ou devolução','↗')}${account.canSeeCosts?metric('Custo registrado',valued.length?formatMoney(valued.reduce((sum,item)=>sum+item.cost,0)):'—',`${losses.length-valued.length} perdas sem custo informado`,'R$'):''}</div>`:''}${disposals.length?`<section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Baixas ${account?'sincronizadas':'desta prévia'}</span><h2>${account?'Histórico de baixas sincronizado':'Motivos registrados neste navegador'}</h2></div>${account?button('Exportar baixas', 'export:disposals',true):''}</div><div class="row-list">${disposals.map(d=>`<div class="list-row"><i class="list-icon warn">${svgIcon('alerta')}</i><div><b>${escapeHtml(d.product)} · ${escapeHtml(d.lot)}</b><small>${escapeHtml(d.reason)} · ${escapeHtml(d.person)} · ${formatDate(d.date)}</small><small>${d.quantity==null?'Quantidade não informada':escapeHtml(`${d.quantity} ${d.measure||''}`)}${Number.isFinite(d.cost)?` · custo registrado ${formatMoney(d.cost)}`:''}</small>${d.notes?`<p>${escapeHtml(d.notes)}</p>`:''}</div></div>`).join('')}</div></section>`:''}`;
  }
  // Histórico de temperaturas por período (GET /v1/portal/registros?entidade=medicao): quando o filtro pede
  // datas antes da janela de 90 dias, a tabela mostra as medições do período inteiro, buscadas por página.
  const MEDICOES_POR_PAGINA=500;
  let historicoTemp={chave:'',itens:[],cursor:null,carregando:false,erro:''};
  function periodoDoHistorico(){
    if(!account||!janela)return null;
    const inicio=inicioDaJanela(),{from,to}=temperatureFilters;
    if(from&&to&&from>to)return null;
    if(!((from&&from<inicio)||(to&&to<inicio)))return null;
    const ate=to||isoToday,de=from||somarDiasIso(ate,-399);
    return {de,ate,longo:diasEntre(de,ate)>400,chave:`${de}|${ate}|${activeUnitId}`};
  }
  const historicoAtivo=()=>{const periodo=periodoDoHistorico();return Boolean(periodo&&!periodo.longo&&historicoTemp.chave===periodo.chave);};
  async function buscarHistoricoTemp({proxima=false}={}){
    const periodo=periodoDoHistorico();if(!periodo||periodo.longo)return;
    if(!proxima||historicoTemp.chave!==periodo.chave)historicoTemp={chave:periodo.chave,itens:[],cursor:null,carregando:false,erro:''};
    const pedido=historicoTemp;if(pedido.carregando)return;
    pedido.carregando=true;pedido.erro='';
    try{
      const pagina=await api.loadRecords({entidade:'medicao',de:periodo.de,ate:periodo.ate,unidade:activeUnitId==='all'?'':activeUnitId,limite:MEDICOES_POR_PAGINA,cursor:proxima?pedido.cursor:undefined});
      if(historicoTemp!==pedido)return;
      pedido.itens=pedido.itens.concat(Array.isArray(pagina?.itens)?pagina.itens:[]);
      pedido.cursor=pagina?.proximoCursor||null;
    }catch(failure){if(historicoTemp===pedido)pedido.erro=failure?.message||'Não foi possível buscar o histórico.';}
    finally{pedido.carregando=false;}
  }
  // Exportação e PDF do período: todas as páginas do histórico.
  async function historicoTempCompleto(){
    if(!historicoAtivo())await buscarHistoricoTemp();
    while(historicoAtivo()&&historicoTemp.cursor&&!historicoTemp.erro)await buscarHistoricoTemp({proxima:true});
    if(historicoTemp.erro)throw new Error(historicoTemp.erro);
  }
  function filteredTemperatures(){
    const filters=temperatureFilters;
    if(filters.from&&filters.to&&filters.from>filters.to)return [];
    const source=historicoAtivo()?historicoTemp.itens:data.temperatures;
    return inScope(source).filter(item=>
      (filters.equipment==='all'||item._equipmentId===filters.equipment)&&
      (!filters.from||(item.date&&item.date>=filters.from))&&
      (!filters.to||(item.date&&item.date<=filters.to))&&
      (filters.status==='all'||(filters.status==='pending'?item.status==='Acompanhar'&&!item.correction:
        filters.status==='corrected'?Boolean(item.correction):item.status===filters.status))
    ).sort((a,b)=>`${b.date||''} ${b.time||''}`.localeCompare(`${a.date||''} ${a.time||''}`));
  }
  function avisoDaJanela(){
    const periodo=periodoDoHistorico();
    if(periodo?.longo)return 'Escolha um período de até 400 dias para ver o histórico.';
    if(periodo)return `Histórico de ${formatDate(periodo.de)} a ${formatDate(periodo.ate)}, buscado no servidor.`;
    return `Mostrando os últimos ${DIAS_DA_JANELA} dias. Escolha um período para ver o histórico.`;
  }
  function temperatureFilterBar(){
    if(!account)return '';
    const names=new Map(inScope(data.equipment).map(item=>[item.id,`${item.name} · ${item.unit}`]));
    for(const item of inScope(data.temperatures))if(item._equipmentId&&!names.has(item._equipmentId))names.set(item._equipmentId,`${item.equipment} · ${item.unit} (histórico)`);
    const invalid=temperatureFilters.from&&temperatureFilters.to&&temperatureFilters.from>temperatureFilters.to;
    return `<section class="card card-pad"><div class="toolbar"><label class="field-label">Equipamento<select data-temperature-filter="equipment"><option value="all">Todos do contexto atual</option>${[...names].map(([id,name])=>`<option value="${escapeHtml(id)}" ${temperatureFilters.equipment===id?'selected':''}>${escapeHtml(name)}</option>`).join('')}</select></label><label class="field-label">De<input type="date" data-temperature-filter="from" value="${escapeHtml(temperatureFilters.from)}"></label><label class="field-label">Até<input type="date" data-temperature-filter="to" value="${escapeHtml(temperatureFilters.to)}"></label><label class="field-label">Resultado<select data-temperature-filter="status">${[['all','Todos'],['Dentro da faixa','Dentro da faixa'],['Acompanhar','Fora da faixa'],['pending','Sem ação registrada'],['corrected','Com ação registrada'],['Sem avaliação','Sem avaliação']].map(([value,label])=>`<option value="${value}" ${temperatureFilters.status===value?'selected':''}>${label}</option>`).join('')}</select></label></div><p role="alert" data-temperature-invalid${invalid?'':' hidden'}>${invalid?'A data final precisa ser igual ou posterior à inicial.':''}</p><p class="muted">Datas inclusivas no fuso America/Sao_Paulo.${janela?'':' Sem datas selecionadas, inclui todo o histórico carregado.'}</p>${janela?`<p class="window-note" data-window-note>${escapeHtml(avisoDaJanela())}</p>`:''}${button('Limpar filtros','temperature-clear',true)}${button('Exportar este recorte','export:temperatures',true,invalid?'disabled':'')}</section>`;
  }
  function temperatureRow(t){return `<tr><td>${t.date?formatDate(t.date):''}<small class="cell-mono">${escapeHtml(t.time)}</small></td><td><b>${previaManager.gatilho('leitura',previaManager.chaveDaLeitura(t),escapeHtml(t.equipment))}</b></td><td>${unitCell(t.unit)}</td><td class="reading-cell">${readingBar(t,Number.isFinite(t.value)?`${umaCasa.format(t.value)} °C`:'—')}</td><td>${escapeHtml(t.person)}</td><td>${pill(t.status)}${account?`<p>${t.correction?`Ação: ${escapeHtml(t.correction)}<small>${escapeHtml(t.correctionBy||'Autoria não informada')}${t.correctionAt?` · ${escapeHtml(new Date(t.correctionAt).toLocaleString('pt-BR'))}`:''}</small>${approvalLine(t)}`:t.status==='Acompanhar'&&account.writeUnitsByModule?.temperaturas?.includes(t._unitId)?button('Registrar ação',`temperature-action:${t._recordId}`,true):''}</p>${t.status==='Acompanhar'&&t._equipmentId&&account.writeUnitsByModule?.temperaturas?.includes(t._unitId)?button('Abrir chamado',`maintenance-ticket:${t._recordId}`,true):''}`:''}</td></tr>`;}
  // Indicadores e tabela do recorte: o filtro redesenha só este bloco, não a página.
  function temperatureResults(){
    const periodo=periodoDoHistorico();
    if(periodo&&!periodo.longo&&(!historicoAtivo()||(!historicoTemp.itens.length&&(historicoTemp.carregando||historicoTemp.erro)))){
      const falha=historicoAtivo()&&historicoTemp.erro;
      return `<section class="card card-pad" data-history-state${falha?'':' aria-busy="true"'}>${falha?`<p role="alert">${escapeHtml(historicoTemp.erro)}</p>${button('Tentar de novo','history-retry:temperatures',true)}`:'<p class="muted">Buscando as medições do período…</p>'}</section>`;
    }
    const temperatures=account?filteredTemperatures():inScope(data.temperatures);
    const rows=temperatures.slice(0,limiteDaLista('temperatures')).map(temperatureRow).join('');
    return `<div class="metrics-row">${metric('Medições no recorte',String(temperatures.length),account?'registros sincronizados':'registros fictícios na prévia','♨')}${metric('Dentro da faixa',String(temperatures.filter(t=>t.status==='Dentro da faixa').length),account?'segundo a avaliação do aplicativo':'conforme o parâmetro desta demonstração','✓')}${metric('Acompanhar',String(temperatures.filter(t=>t.status==='Acompanhar').length),'verificar equipamento e ação','!')}${account?'':metric('Faixa de referência','0 a 5 °C','configurada apenas para esta tela','↔')}</div>
      <section class="card"><div class="table-wrap"><table data-list="temperatures"><thead><tr><th>HORÁRIO</th><th>EQUIPAMENTO</th><th>UNIDADE</th><th>LEITURA</th><th>RESPONSÁVEL</th><th>RESULTADO</th></tr></thead><tbody>${temperatures.length?'':'<tr><td colspan="6">Nenhuma medição encontrada para este recorte.</td></tr>'}${rows}</tbody></table></div>${maisLinhas('temperatures',temperatures.length,{carregarMais:historicoAtivo()&&Boolean(historicoTemp.cursor)})}</section>`;
  }
  function renderTemperatures() {
    return `${pageHeader('SEGURANÇA ALIMENTAR · MEDIÇÕES','Temperaturas','Consulte as medições por equipamento e unidade. A situação segue a faixa registrada no aplicativo.',`${button('Nova medição','new-temperature')}${account?button('Cadastrar equipamento','new-equipment',true):''}`)}
      ${temperatureFilterBar()}
      <div class="temperature-results" data-temperature-results>${temperatureResults()}</div>
      ${account?`<section class="card card-pad" style="margin-top:16px"><h2>Equipamentos da unidade</h2><div class="record-grid">${inScope(data.equipment).map(item=>`<article class="record-card"><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.unit)}</p><p>Faixa: ${item.minimum==null?'sem mínimo':`${escapeHtml(item.minimum)} °C`} a ${item.maximum==null?'sem máximo':`${escapeHtml(item.maximum)} °C`}</p><p>Turnos: ${(item.shifts||[]).map(shift=>({MANHA:'Manhã',TARDE:'Tarde',NOITE:'Noite'})[shift]||shift).map(escapeHtml).join(', ')||'Não definidos'}</p>${pill(item.active?'Ativo':'Inativo')}${account.canManageUnits?button('Editar equipamento',`edit-equipment:${item.id}`,true):''}${button('Manutenção e calibração',`maintenance:${item.id}`,true)}</article>`).join('')||'<p class="empty-state">Nenhum equipamento cadastrado nesta unidade.</p>'}</div></section>`:''}
`;
  }
  function renderDocuments() {
    const all=[...inScope(data.documents).map(d=>({...d,kind:d.kind==='POP'?'POP':d.kind})),...(account?visitTemplates().map(t=>({name:t.corpo.nome,kind:'Checklist',unit:'Todas as unidades',version:`v. ${t.corpo.versao||1}`,validity:templateStatus(t),review:'',reference:`${(t.corpo.itens||[]).length} itens`,_template:t.id})):data.models.map(m=>({name:m.name,kind:m.type==='POP'?'POP':'Checklist',unit:'Todas as unidades',version:m.version||m.status,validity:m.status,review:'',reference:m.ref})))];
    const templatesView=Boolean(account)&&activeModelTab==='checklist';
    const filtered=activeModelTab==='all'?all:all.filter(item=>activeModelTab==='document'?item.kind!=='Checklist':item.kind==='Checklist');
    return `${pageHeader('PADRÕES · ACERVO E VALIDADE','Documentos e POPs','Mantenha procedimentos, referências e checklists visíveis por unidade.',`${account?button('Cadastrar documento','new-document'):''}<button class="button button-secondary button-small" type="button" data-action="documents-tab:all">Todos</button><button class="button button-secondary button-small" type="button" data-action="documents-tab:document">Documentos e POPs</button><button class="button button-primary button-small" type="button" data-action="documents-tab:checklist">Checklists</button>`)}
      <div class="metrics-row">${metric('Itens no acervo',String(all.length),account?'registros sincronizados':'modelos e documentos de exemplo','▧')}${metric('Em vigor',String(all.filter(x=>/vigente|publicado/i.test(x.validity)).length),account?'conforme o status sincronizado':'segundo a prévia','✓')}${metric('Revisões próximas',String(inScope(data.documents).filter(d=>d.validity.startsWith('Renovar')).length),account?'documentos com renovação indicada':'revisar calendário e responsável','◷')}${account?metric('PDFs vinculados',String(inScope(data.documents).filter(item=>item.hasFile).length),'download autorizado por documento','§'):metric('Referências','RDC 216','modelo informativo de boas práticas','§')}</div>
      ${templatesView?renderVisitTemplates():''}<div class="record-grid" ${templatesView?'hidden':''}>${filtered.map(item=>`<article class="record-card"><div class="record-card-head"><span class="status-pill status-info">${escapeHtml(item.kind)}</span>${pill(item.validity)}</div><h2>${escapeHtml(item.name)}</h2><p>${escapeHtml(item.unit)} · ${escapeHtml(item.version)}</p><div class="record-facts"><span>Identificação<b>${escapeHtml(item.version)}</b></span><span>${item.reference?'Referência':'Vencimento'}<b>${item.reference?escapeHtml(item.reference):formatDate(item.review)}</b></span></div><div class="record-card-foot"><span>${item._template?'Modelo de visita':account?'Documento sincronizado':'Acervo demonstrativo'}</span><button class="inline-link" type="button" data-action="${item._template?`template-detail:${escapeHtml(item._template)}`:`document-detail:${escapeHtml(item._recordId||item.name)}`}">Detalhes →</button></div></article>`).join('')}</div>
      <section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Dossiê da unidade</span><h2>Pacote de consulta por período</h2></div>${button(account?'Preparar resumo':'Preparar resumo local','export:dossier',true)}</div>${account?'':'<div class="callout">Na demonstração, o resumo usa os dados de exemplo.</div>'}</section>`;
  }
  let categoriaDosProdutos='todas';
  const resumoDosPrazos=regras=>[['RESFRIADO','Resfriado'],['CONGELADO','Congelado'],['AMBIENTE','Ambiente'],['DESCONGELAMENTO','Descongelamento']]
    .filter(([k])=>regras?.[k]?.quantidade).map(([k,r])=>`${r} ${regras[k].quantidade} ${String(regras[k].unidade).toUpperCase()==='HORAS'?'h':regras[k].quantidade===1?'dia':'dias'}`).join(' · ');
  function renderProducts() {
    const insumos=inScope(data.insumos);
    const todosProdutos=inScope(data.products),categoriasPresentes=[...new Set(todosProdutos.map(p=>p.category).filter(c=>c&&c!=='Produto'))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    if(categoriaDosProdutos!=='todas'&&!categoriasPresentes.includes(categoriaDosProdutos))categoriaDosProdutos='todas';
    const produtosVisiveis=categoriaDosProdutos==='todas'?todosProdutos:todosProdutos.filter(p=>p.category===categoriaDosProdutos);
    const filtroDeCategoria=categoriasPresentes.length?`<div class="et-filtros" role="group" aria-label="Filtrar produtos por categoria" style="margin-bottom:14px">${[['todas','Todas'],...categoriasPresentes.map(c=>[c,c])].map(([v,r])=>`<button type="button" class="et-chip" data-action="product-category:${escapeHtml(v)}" aria-pressed="${v===categoriaDosProdutos}">${escapeHtml(r)}</button>`).join('')}</div>`:'';
    // Só a versão vigente de cada ficha: a revisada some quando outra a substitui (como em appcc.js e boas-praticas.js).
    const todasFichas=inScope(data.fichas||[]);
    const fichasSubstituidas=new Set(todasFichas.map(f=>f.replaces).filter(Boolean));
    const fichas=todasFichas.filter(f=>!fichasSubstituidas.has(f._recordId||f.id));
    const nutritionLabels={kcal:'Energia kcal',carboidratos:'Carboidratos g',acucaresTotais:'Açúcares totais g',acucaresAdicionados:'Açúcares adicionados g',proteinas:'Proteínas g',gordurasTotais:'Gorduras totais g',gordurasSaturadas:'Gorduras saturadas g',gordurasTrans:'Gorduras trans g',fibra:'Fibras g',sodio:'Sódio mg'};
    const nutritionDetails=item=>Object.keys(item.composition||{}).length?`<details class="nutrition-details"><summary>Composição por 100</summary><small>${Object.entries(nutritionLabels).map(([key,label])=>`${label}: ${Number(item.composition[key]||0).toLocaleString('pt-BR')}`).map(escapeHtml).join(' · ')}</small></details>`:'';
    const canArchive=Boolean(account?.canManageUnits&&account.writeModules?.fichas);
    const inventory=insumos.map(item=>`<tr><td><b>${escapeHtml(item.name)}</b>${item.archived?pill('Arquivado'):''}${canArchive&&item._recordId?button(item.archived?'Reativar':'Arquivar',`archive-insumo:${item._recordId}`,true,`aria-label="${item.archived?'Reativar':'Arquivar'} insumo ${escapeHtml(item.name)}"`):''}<small>${escapeHtml(item.source||'Origem não informada')}${item.reference?` · ${escapeHtml(item.reference)}`:''}</small>${nutritionDetails(item)}</td><td>${unitCell(item.unit)}</td><td>${item.cost===null||item.cost===undefined?'Restrito':formatMoney(item.cost)}${item.purchaseQuantity?` / ${escapeHtml(`${item.purchaseQuantity} ${String(item.purchaseUnit||'').toLowerCase()}`)}`:''}</td><td>${escapeHtml([...(item.allergens||[]).map(value=>`Contém ${value}`),...(item.mayContain||[]).map(value=>`Pode conter ${value}`)].join(' · ')||'Sem alergênicos declarados')}</td><td>${item.transgenic?'Sim':'Não'}</td></tr>`).join('');
    return `${pageHeader('PRODUÇÃO · FICHAS TÉCNICAS','Produtos e fichas técnicas','Consulte fichas, custos calculados por ingrediente e o cadastro de insumos por unidade.',`${button('Novo produto','new-product')}${isAllowed('etiquetar')?button('Etiquetar','go:etiquetar',true):''}${button('Nova ficha','new-ficha',true)}${button('Cadastrar insumo','new-insumo',true)}${isAllowed('recall')?button('Recolhimento','go:recall',true):''}`)}
      ${filtroDeCategoria}<div class="record-grid">${produtosVisiveis.map(p=>`<article class="record-card"><div class="record-card-head"><span class="status-pill status-info">${escapeHtml(p.category)}</span><span class="card-kicker">${escapeHtml(p.yield||'')}</span></div><h2>${escapeHtml(p.name)}</h2>${account?`<p class="produto-prazos">${escapeHtml(resumoDosPrazos(p._regras)||'Sem prazo cadastrado: edite para etiquetar.')}</p>`:''}<p>${account?escapeHtml(p.recipeStatus||'Produto sincronizado; ficha técnica ainda não vinculada.'):'Ingredientes, rendimento e informação nutricional de referência.'}</p>${Number.isFinite(p.cost)?`<div class="recipe-price"><span>Custo total<b>${formatMoney(p.cost)}</b></span><span>Porção<b>${formatMoney(p.portion)}</b></span><span>Preço sugerido<b>${formatMoney(p.price)}</b></span></div>`:''}${Array.isArray(p.ingredients)&&p.ingredients.length?`<details class="recipe-details"><summary>Ver ${p.ingredients.length} ingredientes</summary><ul>${p.ingredients.map(item=>`<li>${escapeHtml(item.name)} · ${escapeHtml(String(item.quantity))} ${escapeHtml(item.measure)}${item.resolved?'':' · insumo ausente'}</li>`).join('')}</ul></details>`:''}<div class="record-card-foot">${account&&p._recordId?`<button class="inline-link" type="button" data-action="edit-product:${escapeHtml(p._recordId)}">Editar</button>`:'<span>Uso em fichas técnicas</span>'}<button class="inline-link" type="button" data-action="product-detail:${escapeHtml(p._fichaId||p.name)}">Abrir ficha →</button></div></article>`).join('')}</div>
      ${data.products.length?'':'<p class="empty-state"><b>Nenhum produto cadastrado</b>Produtos e fichas sincronizados aparecerão aqui.</p>'}
      <section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Receitas e preparações</span><h2>Fichas técnicas</h2></div><span class="status-pill status-info">${fichas.length} ${fichas.length===1?'ficha':'fichas'}</span></div><div class="record-grid">${fichas.map(ficha=>`<article class="record-card" id="ficha-${escapeHtml(ficha.id)}"><div class="record-card-head"><span class="status-pill status-info">${escapeHtml(ficha.category||'Preparação')}</span><span class="card-kicker">${escapeHtml(ficha.recipeStatus||'')}</span></div><h2>${escapeHtml(ficha.name)}</h2><p>Versão ${escapeHtml(String(ficha.recipeVersion||1))}${ficha.archived?' · arquivada':''}</p><p>${escapeHtml(ficha.unit)} · ${escapeHtml(String(ficha.portionCount||'—'))} porções · rendimento ${escapeHtml(ficha.yield||'—')}</p>${Number.isFinite(ficha.cost)?`<div class="recipe-price"><span>Custo total<b>${formatMoney(ficha.cost)}</b></span><span>Porção<b>${formatMoney(ficha.portion)}</b></span><span>Preço sugerido<b>${formatMoney(ficha.price)}</b></span></div>`:''}<details class="recipe-details"><summary>Ver ${ficha.ingredients.length} ingredientes</summary><ul>${ficha.ingredients.map(item=>`<li>${escapeHtml(item.name)} · ${escapeHtml(String(item.quantity))} ${escapeHtml(item.measure)}${item.resolved?'':' · insumo ausente'}</li>`).join('')}</ul></details>${ficha.production?button('Folha de produção',`production-sheet:${ficha.id}`,true):''}${account&&!ficha.archived&&canWriteAccountAction(`revise-ficha:${ficha.id}`)?button('Criar nova versão',`revise-ficha:${ficha.id}`,true):''}${canArchive&&ficha._recordId?button(ficha.archived?'Reativar ficha':'Arquivar ficha',`archive-ficha:${ficha._recordId}`,true):''}</article>`).join('')}</div>${fichas.length?'':'<p class="empty-state"><b>Nenhuma ficha técnica sincronizada</b>Crie uma ficha para disponibilizar ingredientes, rendimento e custo calculado no portal e no Android.</p>'}</section>
      <section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Almoxarifado · insumos</span><h2>Compras, composição e alergênicos</h2></div><span class="status-pill status-info">${insumos.length} ${insumos.length===1?'insumo':'insumos'}</span></div><div class="table-wrap"><table><thead><tr><th>INSUMO / ORIGEM</th><th>UNIDADE</th><th>PREÇO DE COMPRA</th><th>ALERGÊNICOS</th><th>TRANSGÊNICO</th></tr></thead><tbody>${inventory}</tbody></table></div>${insumos.length?'':'<p class="empty-state"><b>Nenhum insumo sincronizado</b>Cadastre os ingredientes e seus valores nutricionais para completar as fichas técnicas.</p>'}</section>
      ${account?'':'<section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Rotulagem nutricional</span><h2>Declaração e apresentação</h2></div><span class="status-pill status-warn">Validar regra aplicável</span></div><p class="muted" style="font-size:9px;line-height:1.7;margin:0">O domínio do produto prevê tabela nutricional vertical e horizontal e declaração frontal conforme os parâmetros implementados. A validação das normas por profissional habilitado é uma etapa necessária antes do uso comercial.</p></section>'}`;
  }
  function renderTeam() {
    if(account)return memberManager.render()+kitchenDevicesManager.render();
    const permissionRows=[['Responsável técnica e nutricionista','Visitas, plano de ação, Manual e POPs, APPCC, fichas técnicas, agenda, equipe e assinatura','Todas as unidades','Vê custos e margem'],['Equipe da cozinha','Produtos, lotes e etiquetas, temperaturas, rotinas e ocorrências, nos módulos liberados','Unidades atribuídas','Sem acesso a custos'],['Cliente','Consulta','Unidades atribuídas','Só leitura']];
    return `${pageHeader('ADMINISTRAÇÃO · PAPÉIS E ACESSOS','Equipe e acessos','Entenda o escopo de cada perfil e a unidade a que a pessoa pertence.',button('Convidar pessoa','new-person'))}
      <div class="record-grid">${data.team.map(person=>`<article class="record-card"><div class="record-card-head"><span class="avatar">${escapeHtml(person.initials)}</span>${pill(person.role==='Responsável técnica'?'Acesso integral demonstrativo':'Unidade atribuída')}</div><h2>${escapeHtml(person.name)}</h2><p>${escapeHtml(person.role)}</p><div class="record-facts"><span>Acesso<b>${escapeHtml(person.access)}</b></span><span>Escopo<b>${escapeHtml(person.unit)}</b></span></div><div class="record-card-foot"><span>Permissões de referência</span><button class="inline-link" type="button" data-action="team-detail:${escapeHtml(person.name)}">Ver perfil →</button></div></article>`).join('')}</div>
      <section class="card card-pad" style="margin-top:14px"><div class="card-heading"><div><span class="card-kicker">Perfis do produto</span><h2>Acesso por função e unidade</h2></div></div><div class="table-wrap"><table><thead><tr><th>PERFIL</th><th>MÓDULOS</th><th>UNIDADES</th><th>DADOS RESTRITOS</th></tr></thead><tbody>${permissionRows.map(row=>`<tr>${row.map((v,i)=>`<td>${i===0?`<b>${v}</b>`:escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  // "Novo check-in" tem uma regra só: na conta, quem pode gravar visitas; na prévia, sempre.
  function canCreateCheckin(){return !account||account.canWriteVisits===true;}
  function canWriteAccountAction(action){
    const canWrite=module=>account?.writeModules?.[module]===true;
    if(action.startsWith('action-transition:'))return canWrite('visitas');
    if(!account)return false;
    if(action==='new-unit')return account.canManageUnits===true;
    if(action==='reprint-lots')return [...lotesMarcados].some(k=>{const l=lotByKey(k);return l&&podeMarcarLote(l);});
    if(action==='new-equipment')return account.canManageUnits===true&&scopedUnits().length>0;
    if(action==='new-document')return canWrite('documentos')&&data.units.some(item=>account.writeUnitsByModule?.documentos?.includes(item.id));
    if(action==='new-appointment')return canWrite('agenda')&&data.units.some(item=>item.id)&&data.team.some(item=>item.id);
    if(action==='new-temperature')return canWrite('temperaturas')&&data.equipment.some(item=>item.id&&item.active&&Number.isFinite(item.minimum)&&Number.isFinite(item.maximum));
    if(action==='new-lot')return canWrite('validades')&&data.products.some(item=>item._recordId&&item._unitId);
    // O cadastro de produtos é da cozinha (docs/perfis.md): basta Validades na unidade, como no servidor.
    if(action==='new-product')return canWrite('validades')&&unitNames('validades').length>0;
    if(action.startsWith('edit-product:')){const produto=(data.products||[]).find(item=>item._recordId===action.slice(13));return Boolean(produto&&canWrite('validades')&&account.writeUnitsByModule?.validades?.includes(produto._unitId));}
    if(action==='new-insumo')return account.canManageUnits===true&&canWrite('fichas')&&data.units.some(item=>item.id);
    if(action==='new-ficha'||action.startsWith('revise-ficha:'))return account.canManageUnits===true&&canWrite('fichas')&&data.units.some(item=>item.id)&&data.insumos.some(item=>item._recordId&&item._unitId);
    if(action==='new-issue')return canWrite('visitas')&&data.routines.some(item=>item._recordId&&item._unitId);
    if(action==='new-checkin')return canCreateCheckin();
    if(action==='new-disposal')return canWrite('validades')&&data.lots.some(item=>item.status!=='Baixado'&&item._recordId);
    if(action.startsWith('dispose-lot:')){const lot=lotByKey(action.slice(12));return Boolean(canWrite('validades')&&lot&&lot.status!=='Baixado'&&lot._recordId);}
    return false;
  }
  const renderers={dashboard:renderDashboard,etiquetar:()=>etiquetarManager.render(),routines:renderRoutines,issues:renderIssues,actions:renderActions,agenda:renderAgenda,reports:renderReports,lots:renderLots,temperatures:renderTemperatures,documents:renderDocuments,units:renderUnits,products:renderProducts,team:renderTeam,appcc:()=>appccManager.render(),alergenos:()=>alergenosManager.render(),manual:()=>manualManager.render(),legislation:()=>legislationManager.render(),settings:()=>settingsManager.render()+alertsManager.render(),clients:()=>clientsManager.render(),suppliers:()=>suppliersManager.render(),trainings:()=>trainingsManager.render(),mural:()=>muralManager.render(),recall:()=>recallManager.render(),ocorrencias:()=>ocorrenciasManager.render()};
  // Na conta, os botões que a pessoa não pode usar ficam escondidos (vale para a tela e para as linhas novas das listas).
  function applyAccountGuards(scope){
    if(!account)return;
    scope.querySelectorAll('[data-action]').forEach(node=>{
      const action=node.dataset.action;
      if(action.startsWith('new-')||action.startsWith('edit-product:')||action.startsWith('verify-action:')||action.startsWith('dispose-lot:')||action.startsWith('start-routine:')||action.startsWith('action-transition:'))node.hidden=!canWriteAccountAction(action);
      if(action==='new-unit'&&!account.canManageUnits)node.hidden=true;
      if(['new-action','new-person'].includes(action)||action.startsWith('verify-action:')||action.startsWith('start-routine:'))node.hidden=true;
    });
  }
  // Redesenha só o corpo de uma lista e o rodapé "Mostrar mais".
  const LISTAS={
    temperatures:()=>{const items=account?filteredTemperatures():inScope(data.temperatures);return {total:items.length,carregarMais:historicoAtivo()&&Boolean(historicoTemp.cursor),body:(items.length?'':'<tr><td colspan="6">Nenhuma medição encontrada para este recorte.</td></tr>')+items.slice(0,limiteDaLista('temperatures')).map(temperatureRow).join('')};},
    lots:()=>{const items=lotesVisiveis();return {total:items.length,body:items.slice(0,limiteDaLista('lots')).map(lotRow).join('')};},
    routines:()=>({total:filteredRoutines().length,body:routineTableBody()}),
    pending:()=>({total:pendingList.listed.length,body:pendingTableBody()})
  };
  function refreshList(key){
    const table=root.querySelector(`[data-list="${key}"]`),more=root.querySelector(`[data-list-more="${key}"]`);if(!table||!more)return;
    indexar();
    const {total,body,carregarMais=false}=LISTAS[key]();
    root.classList.remove('view-enter');
    table.tBodies[0].innerHTML=body;applyAccountGuards(table);
    more.outerHTML=maisLinhas(key,total,{carregarMais});
  }
  function showMore(key){
    if(!LISTAS[key])return;
    linhasVisiveis[key]=limiteDaLista(key)+LINHAS_POR_VEZ;
    const table=root.querySelector(`[data-list="${key}"]`),before=table?table.tBodies[0].rows.length:0;
    refreshList(key);
    // O foco vai para a primeira linha nova, e a pessoa continua a leitura de onde parou.
    const first=root.querySelector(`[data-list="${key}"]`)?.tBodies[0].rows[before];
    if(first){first.tabIndex=-1;first.focus({preventScroll:true});}
  }
  // Filtro de temperatura: troca só indicadores e tabela; os campos do filtro ficam onde estão, com o foco.
  function refreshTemperatureResults(){
    if(currentView!=='temperatures'){render('temperatures');return;}
    const results=root.querySelector('[data-temperature-results]');if(!results){render('temperatures');return;}
    delete linhasVisiveis.temperatures;
    indexar();
    const invalid=Boolean(temperatureFilters.from&&temperatureFilters.to&&temperatureFilters.from>temperatureFilters.to);
    const alert=root.querySelector('[data-temperature-invalid]');if(alert){alert.hidden=!invalid;alert.textContent=invalid?'A data final precisa ser igual ou posterior à inicial.':'';}
    const exportButton=root.querySelector('[data-action="export:temperatures"]');if(exportButton)exportButton.disabled=invalid;
    const note=root.querySelector('[data-window-note]');if(note)note.textContent=avisoDaJanela();
    root.classList.remove('view-enter');
    results.innerHTML=temperatureResults();applyAccountGuards(results);
    garantirHistoricoTemp();
  }
  // O filtro pediu datas antes da janela: busca a primeira página e redesenha a tabela quando chegar.
  function garantirHistoricoTemp(){
    if(currentView!=='temperatures')return;
    const periodo=periodoDoHistorico();
    if(!periodo||periodo.longo||(historicoTemp.chave===periodo.chave&&(historicoTemp.itens.length||historicoTemp.carregando||historicoTemp.erro)))return;
    buscarHistoricoTemp().then(()=>{if(currentView==='temperatures'&&!portal.hidden)refreshTemperatureResults();});
  }
  async function carregarMaisHistorico(){
    const button=root.querySelector('[data-action="history-more:temperatures"]');if(button){button.disabled=true;button.textContent='Carregando…';}
    const antes=historicoTemp.itens.length;
    await buscarHistoricoTemp({proxima:true});
    if(currentView!=='temperatures')return;
    if(historicoTemp.erro){toast(historicoTemp.erro,'error');if(button){button.disabled=false;button.textContent='Carregar mais';}return;}
    if(historicoTemp.itens.length>antes)showMore('temperatures');else refreshList('temperatures');
  }
  // Área cujo módulo ainda está chegando: título da área e um aviso curto no lugar do conteúdo.
  function areaCarregando(view){return `${pageHeader('',labels[view],'Carregando esta área…')}<section class="card card-pad" data-area-carregando aria-busy="true"><p class="muted">Carregando esta área…</p></section>`;}
  function render(view=currentView, moveFocus=false) {
    window.BopraRelatorios?.limparImpressao();
    refreshToday();
    updateIdentity();
    document.querySelector('[data-action="billing"]').hidden=!account?.canManageUnits;
    const nextView=labels[view]&&isAllowed(view)?view:'dashboard';
    // Outra área: as listas voltam às primeiras 100 linhas e o filtro de rotinas volta a "Todas".
    if(nextView!==currentView){reiniciarListas();Object.assign(routineFilters,{unit:'all',status:'all'});}
    currentView=nextView;
    indexar();
    // A entrada da área é só CSS: a classe vai antes do HTML novo, e os nós novos animam sem forçar layout.
    const pronta=areaCarregada(currentView);
    const animate=pronta&&animatedView!==currentView&&!reducedMotion.matches;
    if(pronta)animatedView=currentView;
    root.classList.toggle('view-enter',animate);
    root.innerHTML=renderUnitContext()+(pronta?renderers[currentView]():areaCarregando(currentView));
    if(animate)countMetrics();
    applyAccountGuards(root);
    previaManager.aoRedesenhar();
    if(!pronta){
      const pedida=currentView;
      carregarArea(pedida).then(()=>{if(currentView===pedida&&!portal.hidden)render(pedida,moveFocus);},failure=>{
        if(currentView!==pedida)return;
        const box=root.querySelector('[data-area-carregando]');
        if(box)box.innerHTML=`<p role="alert">${escapeHtml(failure.message)}</p>${button('Tentar de novo',`go:${pedida}`)}`;
      });
    }
    if(currentView==='team'&&account){memberManager.bind(root);kitchenDevicesManager.bind(root);}
    if(currentView==='settings'){settingsManager.bind(root);alertsManager.bind(root);}
    if(pronta&&currentView==='clients')clientsManager.bind(root);
    if(pronta&&currentView==='trainings')trainingsManager.bind(root);
    if(pronta&&currentView==='suppliers')suppliersManager.bind(root);
    if(pronta&&currentView==='mural')muralManager.bind(root);
    if(pronta&&currentView==='etiquetar')etiquetarManager.bind(root);
    if(pronta&&currentView==='legislation')legislationManager.bind(root);
    if(pronta&&currentView==='appcc')appccManager.bind(root);
    if(pronta&&currentView==='alergenos')alergenosManager.bind(root);
    if(pronta&&currentView==='manual')manualManager.bind(root);
    if(pronta&&currentView==='recall')recallManager.bind(root);
    if(currentView==='ocorrencias')ocorrenciasManager.bind(root);
    if(pronta)garantirHistoricoTemp();
    document.getElementById('current-area').textContent=labels[currentView];
    document.querySelectorAll('[data-view]').forEach(item=>{
      const active=item.dataset.view===currentView;
      item.classList.toggle('active',active);
      if(item.classList.contains('nav-item')) active?item.setAttribute('aria-current','page'):item.removeAttribute('aria-current');
    });
    if(moveFocus){const h=root.querySelector('h1');if(h){h.focus({preventScroll:true});root.scrollIntoView({block:'start',behavior:'smooth'});}}
    // Guia de primeiro acesso (guia.js): só com a área já desenhada, sem o cartão de carregando.
    if(pronta)window.BopraGuia?.aoDesenhar(currentView,account?account.id:`demo:${currentPerson().name}`);
  }
  function enterDemo(view=location.hash.slice(1)) {
    account=null;data=loadData();
    setSession(SESSION_KEY,'preview');
    login.hidden=true;portal.hidden=false;
    const destination=labels[view]&&isAllowed(view)?view:'dashboard';
    if(location.hash!==`#${destination}`) history.replaceState(null,'',`#${destination}`);
    render(destination);
  }
  function leaveDemo() {
    removeSession(SESSION_KEY);
    removeSession(PERSON_KEY);
    document.body.classList.remove('menu-open');
    location.assign(demoOnly?'../index.html':location.pathname);
  }
  // Sair da conta: nada da organização fica na memória nem no HTML escondido do portal.
  function clearAccount(){
    account=null;data=loadData();activeUnitId='all';
    Object.assign(temperatureFilters,{equipment:'all',from:'',to:'',status:'all'});
    Object.assign(reportFilters,{unit:'all',range:'Últimos 30 dias',model:'all'});
    reiniciarListas();Object.assign(routineFilters,{unit:'all',status:'all'});
    snapshotDaConta=null;janela=null;proximoDesde=null;dadosCompletos=null;historicoTemp={chave:'',itens:[],cursor:null,carregando:false,erro:''};
    memberManager.invalidate();
    if(dialog.open)dialog.close();
    dialog.replaceChildren();root.replaceChildren();document.getElementById('toast-region').replaceChildren();
    const results=document.getElementById('search-results');results.hidden=true;results.replaceChildren();document.getElementById('global-search').value='';
    const banner=document.getElementById('plan-banner');if(banner){banner.hidden=true;banner.replaceChildren();}
    for(const [node,text] of signedOutLabels)node.textContent=text;
    updateIdentity();closeMenu();
  }
  function enterAccount(user,snapshot,view=location.hash.slice(1)){
    const source=snapshot?.dados??snapshot?.data??snapshot?.snapshot??snapshot;
    if(!source||typeof source!=='object')throw new Error('A API não devolveu os dados da operação.');
    account={...user,canManageUnits:source.canManageUnits===true,canManageTemplates:source.canManageTemplates===true,canSeeCosts:source.canSeeCosts===true,organization:snapshot.organizacao??snapshot.organization??user.organization,canWriteVisits:source.canWriteVisits===true,writeModules:source.writeModules&&typeof source.writeModules==='object'?source.writeModules:{},writeUnitsByModule:source.writeUnitsByModule&&typeof source.writeUnitsByModule==='object'?source.writeUnitsByModule:{},readUnitsByModule:source.readUnitsByModule&&typeof source.readUnitsByModule==='object'?source.readUnitsByModule:null};
    reportFilters.unit='all';reportFilters.range='Últimos 30 dias';reportFilters.model='all';
    dadosCompletos=null;historicoTemp={chave:'',itens:[],cursor:null,carregando:false,erro:''};
    data=Object.fromEntries(Object.keys(defaultData).map(key=>[key,Array.isArray(source[key])?source[key]:[]]));
    if(temperatureFilters.equipment!=='all'&&!data.equipment.some(item=>item.id===temperatureFilters.equipment)&&!data.temperatures.some(item=>item._equipmentId===temperatureFilters.equipment))temperatureFilters.equipment='all';
    const savedUnit=getSession(scopeKey());
    activeUnitId=savedUnit&&data.units.some(unit=>unit.id===savedUnit)?savedUnit:'all';
    if(savedUnit&&savedUnit!==activeUnitId)removeSession(scopeKey());
    if(!data.team.length)data.team=[{id:user.id,initials:initials(user.name),name:user.name,role:accountRole(),access:'Acesso por organização',unit:'Todas as unidades'}];
    removeSession(SESSION_KEY);
    login.hidden=true;portal.hidden=false;
    const destination=labels[view]&&isAllowed(view)?view:'dashboard';
    if(location.hash!==`#${destination}`)history.replaceState(null,'',`#${destination}`);
    const footer=document.querySelector('.portal-footer>span');footer.textContent='Bopra';
    render(destination);
    void refreshPlanBanner();
    if(subscriptionPlan&&account.canManageUnits)void openSubscription();
  }
  // Faixa de assinatura: o cliente vê os dias de avaliação e o caminho para o plano
  // antes de esbarrar no bloqueio de gravação.
  async function refreshPlanBanner(){
    const banner=document.getElementById('plan-banner');if(!banner)return;banner.hidden=true;
    if(!account?.canManageUnits||!api?.loadSubscription)return;
    try{
      const subscription=(await api.loadSubscription())?.assinatura||{},status=subscription.status||'none';
      const raw=status==='trialing'?subscription.trial_end:subscription.current_period_end;
      const end=typeof raw==='number'?raw*1000:Date.parse(raw||'');
      const days=Number.isFinite(end)?Math.ceil((end-Date.now())/86400000):null;
      let text='';
      // Tolerância de 7 dias depois da recusa ou do fim do período pago (docs/planos-e-precos.md).
      const grace=subscription.tolerancia===true&&Number.isSafeInteger(subscription.toleranciaAte);
      if(grace)text=`Pagamento pendente. Regularize até ${new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit'}).format(new Date(subscription.toleranciaAte*1000))} para não bloquear novos registros.`;
      else if(status==='trialing'&&days!==null&&days>=0)text=days<=1?'Sua avaliação termina hoje. Escolha um plano para continuar registrando sem interrupção.':`Avaliação gratuita: faltam ${days} dias. Escolha um plano quando quiser; o prazo é preservado.`;
      else if(status==='past_due'||status==='unpaid')text='Pagamento pendente. Os novos registros estão bloqueados até regularizar; o histórico continua disponível.';
      else if(status==='none')text='Comece a avaliação gratuita de 14 dias para registrar a operação. Sem cartão e sem cobrança durante o período.';
      else if(status!=='active'&&status!=='trialing')text='Sua avaliação ou assinatura não está vigente. O histórico continua disponível; novos registros dependem de um plano.';
      if(!text||!account)return;
      banner.className=`plan-banner${status==='trialing'&&days>3?'':' is-urgent'}`;
      banner.innerHTML=`<p>${escapeHtml(text)}</p><button class="button button-primary button-small" type="button" data-action="billing">${status==='none'?'Começar avaliação':grace?'Ver assinatura':'Ver planos'}</button>`;
      banner.hidden=false;
    }catch{}
  }
  // Idioma depois de entrar: o da conta, que vale em qualquer aparelho. Quem
  // trocou o idioma na tela de entrada, nesta aba, grava a escolha na conta.
  async function applyAccountLanguage(user){
    let escolhido=null;try{escolhido=sessionStorage.getItem('bopra-idioma-escolhido');sessionStorage.removeItem('bopra-idioma-escolhido');}catch{}
    const pedido=escolhido==='es'?'es':escolhido==='pt'?'pt-BR':null;
    if(pedido&&pedido!==user.language){
      try{const atualizado=await api.setLanguage(pedido);Object.assign(user,{language:atualizado.language,region:atualizado.region});}
      catch{i18n?.definir(pedido);return;}
    }
    i18n?.definir(user.language||'pt-BR');
  }
  async function changeLanguage(next){
    if(!i18n)return;
    if(account){
      try{const atualizado=await api.setLanguage(next);account.language=atualizado.language;account.region=atualizado.region;i18n.definir(atualizado.language);}
      catch(failure){toast(failure.message||'Não foi possível salvar o idioma.','error');}
      return;
    }
    i18n.definir(next);
  }
  // Senha inicial dada pelo gestor: a troca (troca-de-senha.js) vem antes de qualquer dado,
  // porque a API recusa as outras rotas com TROCA_DE_SENHA_OBRIGATORIA.
  function requirePasswordChange(user){
    if(!user?.mustChangePassword)return Promise.resolve();
    const troca=window.BopraTrocaDeSenha;
    if(typeof troca?.exigirTrocaDeSenha!=='function')return Promise.reject(new Error('Esta conta precisa trocar a senha, mas a tela de troca não carregou. Atualize a página e tente novamente.'));
    return new Promise((resolve,reject)=>troca.exigirTrocaDeSenha(user,{api,aoConcluir:resolve,aoCancelar:()=>reject(new Error('Troque a senha inicial para entrar na conta.'))}));
  }
  async function restoreAccount(){
    if(demoOnly)return;
    const user=await api?.restoreSession();if(!user)return;
    try{await requirePasswordChange(user);}catch(failure){await api.signOut().catch(()=>{});const error=document.getElementById('login-error');error.textContent=failure.message;error.hidden=false;return;}
    try{const snapshot=await carregarSnapshotDaConta();await applyAccountLanguage(user);enterAccount(user,snapshot);}
    catch{document.getElementById('login-error').textContent='Sua sessão existe, mas não foi possível carregar os dados da organização. Tente novamente.';document.getElementById('login-error').hidden=false;}
  }
  function toast(message,type='') {
    const node=document.createElement('div');node.className=`toast ${type}`;node.textContent=message;
    const region=document.getElementById('toast-region');while(region.children.length>=3)region.firstElementChild.remove();region.append(node);setTimeout(()=>node.remove(),3600);
    if(type!=='error'&&/salv|registrad|criad|atualizad|adicionad|redefinid|desativad|reativad|conclu|resposta/i.test(message)&&!/não |indispon|ainda|nenhum registro/i.test(message))window.dispatchEvent(new CustomEvent('bopra:success',{detail:{message}}));
  }
  function go(view) { if(!labels[view])return;if(!isAllowed(view)){toast(account?'Esta área não está disponível para seu perfil.':'Esta área não está disponível neste perfil demonstrativo.');return;}history.pushState(null,'',`#${view}`);render(view,true);closeMenu(); }
  function closeMenu(){const wasOpen=document.body.classList.contains('menu-open');document.body.classList.remove('menu-open');document.querySelector('[data-action="menu"]')?.setAttribute('aria-expanded','false');document.getElementById('sidebar-backdrop').hidden=true;syncSidebar();if(wasOpen&&document.getElementById('sidebar').contains(document.activeElement))document.querySelector('[data-action="menu"]')?.focus();}
  // Gaveta fechada no celular fica fora da ordem do Tab e do leitor de tela.
  const compactLayout=window.matchMedia('(max-width:920px)');
  function syncSidebar(){const sidebar=document.getElementById('sidebar');if(sidebar)sidebar.inert=compactLayout.matches&&!document.body.classList.contains('menu-open');}
  compactLayout.addEventListener('change',syncSidebar);syncSidebar();
  // Troca de área: entrada curta da view e contagem dos indicadores numéricos.
  let animatedView='';
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  function countMetrics(){
    // A contagem é só desenho (data-count, mostrado pelo CSS): o texto do indicador fica sempre com o valor real.
    root.querySelectorAll('.metric-value').forEach(node=>{
      const target=node.textContent.trim();if(!/^\d{1,5}$/.test(target)||target==='0')return;
      const end=Number(target),start=performance.now(),duration=620;
      const step=now=>{if(!node.isConnected)return;const t=Math.min(1,(now-start)/duration);if(t<1){node.dataset.count=String(Math.round(end*(1-Math.pow(1-t,3))));requestAnimationFrame(step);}else delete node.dataset.count;};
      node.dataset.count='0';requestAnimationFrame(step);
    });
  }
  function field(label,name,type='text',placeholder='',required=true,attrs='',value='') { return `<label class="field-label">${escapeHtml(label)}<input name="${escapeHtml(name)}" type="${escapeHtml(type)}" ${required?'required':''} placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}" ${attrs}></label>`; }
  function selectField(label,name,options,selected=options[0]){return `<label class="field-label">${escapeHtml(label)}<select name="${escapeHtml(name)}" required>${options.map(v=>`<option value="${escapeHtml(v)}" ${v===selected?'selected':''}>${escapeHtml(v)}</option>`).join('')}</select></label>`;}
  // Com `optional`, a opção vazia (ex.: UF "Não informada") vale como resposta: sem `required`.
  function selectChoiceField(label,name,choices,selected=choices[0]?.value,{optional=false}={}){return `<label class="field-label">${escapeHtml(label)}<select name="${escapeHtml(name)}"${optional?'':' required'}>${choices.map(item=>`<option value="${escapeHtml(item.value)}" ${item.value===selected?'selected':''}>${escapeHtml(item.label)}</option>`).join('')}</select></label>`;}
  function selectRecordsField(label,name,records,{value=record=>record.id,text=record=>record.name,selected=''}={}){
    const eligible=records.filter(record=>value(record));
    return `<label class="field-label">${escapeHtml(label)}<select name="${escapeHtml(name)}" required>${eligible.map(record=>{const key=String(value(record));return `<option value="${escapeHtml(key)}" ${key===selected?'selected':''}>${escapeHtml(text(record))}</option>`;}).join('')}</select></label>`;
  }
  function randomUuid(){
    if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID();
    if(globalThis.crypto?.getRandomValues){const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;return [...bytes].map((byte,index)=>`${[4,6,8,10].includes(index)?'-':''}${byte.toString(16).padStart(2,'0')}`).join('');}
    throw new Error('Este navegador não oferece identificadores seguros para salvar o registro.');
  }
  // C1: o id de um registro novo nasce quando o formulário abre, como no
  // equipamento. Se a resposta da gravação se perder e a pessoa salvar de novo,
  // o reenvio leva o mesmo id, o mesmo instante e a mesma reserva de código, e
  // o servidor responde "já aplicado" em vez de criar um segundo registro.
  function creationDraft(){
    let at=null;const codes=new Map();
    return {id:randomUuid(),now(){return at??=Date.now();},
      async lotCode(args){const key=`${args.unidadeId}|${args.data}`;if(!codes.has(key))codes.set(key,await api.allocateLotCode(args));return codes.get(key);}};
  }
  function unitRecord(name){const matches=scopedUnits().filter(item=>item.name===name&&item.id);if(matches.length>1)throw new Error('Há unidades com o mesmo nome. Selecione a unidade no contexto do painel antes de cadastrar.');const unit=matches[0];if(!unit)throw new Error('A unidade selecionada não está disponível nesta sessão.');return unit;}
  function personRecord(name){const person=data.team.find(item=>item.name===name&&item.id);if(!person)throw new Error('O responsável selecionado não está disponível nesta sessão.');return person;}
  function greeting(){const hour=new Date().getHours();return hour<5||hour>=18?'Boa noite':hour<12?'Bom dia':'Boa tarde';}
  function rejectionMessage(reason){return ({BAIXA_INVALIDA:'Confira motivo, quantidade e observação da baixa.',BAIXA_JA_REGISTRADA:'Este lote já recebeu uma baixa. Atualize os dados para consultar o histórico.',DOCUMENTO_INVALIDO:'Confira título, categoria, datas e versão anterior do documento. Alterações de conteúdo exigem nova versão.',COMPROMISSO_INVALIDO:'Confira data, duração e responsável. A pessoa precisa ter acesso à agenda da unidade.',FICHA_INVALIDA:'Revise os dados da ficha: nome, rendimento, porções e ingredientes.',FICHA_REFERENCIA_INVALIDA:'A versão anterior, o produto ou algum insumo não está disponível nesta unidade. Atualize os dados e revise a ficha.',SEM_PERMISSAO:'Seu perfil não tem permissão para gravar este registro.',VERSAO_CONFLITANTE:'Este registro foi atualizado por outra pessoa. Atualize os dados e tente novamente.',VERSAO_BASE_AUSENTE:'A versão atual do registro não está disponível. Atualize os dados e tente novamente.',REGISTRO_JA_EXISTE:'Este registro já existe. Atualize os dados e tente novamente.',UNIDADE_OBRIGATORIA:'Selecione uma unidade válida.',REGISTRO_PAI_NAO_ENCONTRADO:'O registro relacionado não está mais disponível.',CAMPO_TENANT_NAO_PERMITIDO:'O registro contém um campo de organização inválido.',ACAO_CORRETIVA_INVALIDA:'A etapa exige descrição da ação, execução e verificação de eficácia válidas.',ROTEIRO_INVALIDO:'Revise o modelo: nome de 3 a 160 caracteres, pelo menos um item e campos de cada tipo completos.',ROTEIRO_PUBLICADO_IMUTAVEL:'Modelo publicado não muda: crie uma nova versão. O modelo do sistema é somente leitura.',ROTEIRO_VERSAO_INVALIDA:'A versão anterior deste modelo não confere. Atualize a página e crie a nova versão a partir da vigente.',RESPOSTA_INCOERENTE:'O resultado não confere com o valor informado para este item. Revise a resposta.',PERFIL_SEM_PERMISSAO:'Só a responsável técnica ou a nutricionista criam e alteram modelos de visita.',VISITA_INVALIDA:'Confira os dados da visita e dos itens extras.',INSUMO_INVALIDO:'Revise os dados do insumo.',ASSINATURA_NECESSARIA:'Sua assinatura precisa estar vigente para salvar novas operações. Seu histórico continua disponível: abra Assinatura no menu para escolher um plano.'})[reason]||'O servidor recusou este registro. Atualize os dados e revise as permissões.';}
  async function saveAccountChange({entity,recordId,type='criacao',body,version=0,success='Registro salvo e registrado na trilha.'}){
    if(!account||!api?.saveChange)throw new Error('A gravação da conta não está disponível nesta sessão.');
    const changeId=randomUuid();
    const result=await api.saveChange({id:changeId,entidade:entity,registroId:recordId,tipo:type,corpo:JSON.stringify(body),criadaEmMillis:Date.now(),versaoBase:version});
    const accepted=Array.isArray(result?.aceitos)&&result.aceitos.includes(changeId);
    if(!accepted){const rejection=Array.isArray(result?.recusados)?result.recusados.find(item=>item.id===changeId):null;throw new Error(rejectionMessage(rejection?.motivo));}
    let refreshed=true;
    try{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,currentView);}
    catch{refreshed=false;}
    toast(refreshed?success:`${success} A lista não atualizou; recarregue a área para buscar os dados novos.`,refreshed?'':'error');
  }
  function openForm({kicker='Nova atividade',title,fields,submit='Salvar registro',hint='',onSubmit}) {
    const about=`${title} ${kicker}`.toLocaleLowerCase('pt-BR');
    const icon=/temperatura|medição|equipamento/.test(about)?'termometro':/lote|baixa|perda|insumo/.test(about)?'caixa':/compromisso|agenda/.test(about)?'agenda':/ação|ocorrência|não conformidade/.test(about)?'alvo':/unidade/.test(about)?'unidade':/checklist|modelo|visita|item/.test(about)?'lista':'';
    dialog.innerHTML=`<div class="dialog-head"${icon?` data-icon="${icon}"`:''}><div><span>${escapeHtml(kicker)}</span><h2 id="dialog-title">${escapeHtml(title)}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><form class="dialog-form" id="record-form">${fields}<p class="login-error" role="alert" data-form-error hidden></p>${hint?`<p class="dialog-hint">${escapeHtml(hint)}</p>`:''}<div class="dialog-actions"><button class="button button-secondary button-small" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary button-small" type="submit">${escapeHtml(submit)}</button></div></form>`;
    dialog.showModal();
    dialog.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();const submitButton=event.currentTarget.querySelector('[type=submit]');if(submitButton.disabled)return;const formError=event.currentTarget.querySelector('[data-form-error]');if(formError)formError.hidden=true;submitButton.disabled=true;submitButton.textContent='Salvando…';
      try{await onSubmit(new FormData(event.currentTarget));dialog.close();}
      catch(error){submitButton.disabled=false;submitButton.textContent=submit;if(formError){formError.textContent=error.message||'Revise os campos e tente novamente.';formError.hidden=false;}else toast(error.message||'Revise os campos e tente novamente.','error');}
    });
  }
  const unitNames=module=>{
    const units=scopedUnits();
    if(!account||!module)return units.map(unit=>unit.name);
    const allowed=new Set(account.writeUnitsByModule?.[module]||[]);
    return units.filter(unit=>allowed.has(unit.id)).map(unit=>unit.name);
  };
  // Cadastro de produto (proposta aprovada em 04/11/2026): categoria escolhida numa lista e o prazo de
  // cada conservação no mesmo formulário, que é o que a tela Etiquetar usa para calcular a validade.
  const CATEGORIAS_PADRAO=['Molhos','Carnes','Aves','Peixes','Guarnições','Sopas','Bases e caldos','Panificação','Sobremesas'];
  // Sugestões de implantação do núcleo (RegraDeValidade.SUGESTAO_POR_CONSERVACAO); a RT confirma.
  const PRAZOS_SUGERIDOS=[['RESFRIADO','Resfriado',3,'DIAS',true],['CONGELADO','Congelado',90,'DIAS',true],['AMBIENTE','Temperatura ambiente',4,'HORAS',false],['DESCONGELAMENTO','Descongelamento',24,'HORAS',true]];
  function categoriasDoPortal(){const usadas=new Set((data.products||[]).map(p=>p.category).filter(c=>c&&c!=='Produto'));return [...CATEGORIAS_PADRAO,...[...usadas].filter(c=>!CATEGORIAS_PADRAO.includes(c)).sort((a,b)=>a.localeCompare(b,'pt-BR'))];}
  /** Reimprime as etiquetas dos lotes marcados num PDF só (ou na impressão do navegador), com o motivo pedido uma vez. */
  function reimprimirEmLote(){
    const lotes=[...lotesMarcados].map(k=>lotByKey(k)).filter(l=>l&&podeMarcarLote(l));
    if(!lotes.length){toast('Marque os lotes na lista para reimprimir.');return;}
    const modulo=window.BopraEtiquetas,jaImpressos=lotes.filter(l=>Number(l._etiquetas)>0).length;
    const formatos=Object.entries(modulo.regras.FORMATOS).map(([value,f])=>({value,label:f.rotulo}));
    const motivos=modulo.MOTIVOS_DE_REIMPRESSAO.map(m=>({value:m.value,label:m.label}));
    const registrados=new Set();let emitidas=null;
    openForm({title:lotes.length===1?'Reimprimir 1 lote':`Reimprimir ${lotes.length} lotes`,kicker:'Etiquetas',submit:'Gerar etiquetas (PDF)',
      fields:`<div class="callout">${lotes.map(l=>`<b>${escapeHtml(l.id)}</b> ${escapeHtml(l.product)}`).join(' · ')}</div><div class="grid-two">${selectChoiceField('Formato','formato',formatos,'ETIQUETA_60X40')}${field('Cópias de cada lote','copias','number','1',true,'min="1" max="50" step="1"','1')}</div>${jaImpressos?selectChoiceField(jaImpressos===lotes.length?'Motivo da reimpressão':`Motivo da reimpressão (${jaImpressos} já tinham etiqueta)`,'motivo',[{value:'',label:'Selecione o motivo'},...motivos],'',{optional:true}):''}<label class="prazo-marca"><input type="checkbox" name="navegador"><span>Abrir a impressão do navegador em vez de baixar o PDF</span></label>`,
      hint:'Cada lote fica com o registro da etiqueta: quem emitiu, quando, quantas cópias e o motivo.',
      onSubmit:async f=>{
        // Etiquetas já geradas: a nova tentativa só registra os lotes que faltaram, com a versão recarregada.
        if(emitidas){
          const faltam=lotes.filter(l=>!registrados.has(lotKey(l))).map(l=>lotByKey(lotKey(l))).filter(Boolean);
          await registrarLotes(faltam,emitidas);return concluir(emitidas);
        }
        const formato=f.get('formato'),copias=Number(f.get('copias')),motivo=String(f.get('motivo')||'');
        if(!Number.isInteger(copias)||copias<1||copias>50)throw new Error('Informe de 1 a 50 cópias de cada lote.');
        if(jaImpressos&&!motivo)throw new Error('Escolha o motivo da reimpressão.');
        const conteudos=lotes.map(l=>({conteudo:modulo.regras.conteudo(labelsManager.dadosDoLote(l),formato),copias,urlDoQr:labelsManager.urlDoQr(l)}));
        if(f.get('navegador'))modulo.imprimirHtmlDeVarias(conteudos,formato);
        else{const bytes=await modulo.gerarPdfDeVarias(conteudos,formato,{titulo:'Etiquetas'});const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=`etiquetas-${isoToday}.pdf`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
        emitidas={copias,rotuloDoFormato:modulo.regras.FORMATOS[formato].rotulo,motivo};
        await registrarLotes(lotes,emitidas);
        return concluir(emitidas);
      }});
    async function registrarLotes(lista,{copias,rotuloDoFormato,motivo}){
      try{
        for(const l of lista){
          await labelsManager.registrarEmissao(l,{copias,rotuloDoFormato,motivo:Number(l._etiquetas)>0?motivo:''});
          registrados.add(lotKey(l));lotesMarcados.delete(lotKey(l));
        }
      }catch(erro){
        // Parou no meio: recarrega os lotes para a nova tentativa usar a versão atual dos que faltaram.
        try{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,currentView);}catch{}
        const falta=lotes.length-registrados.size;
        throw new Error(`${registrados.size} de ${lotes.length} lotes registrados; ${falta===1?'falta 1':`faltam ${falta}`}. As etiquetas já saíram: toque de novo para registrar só o que faltou. (${erro.message||'Falha ao registrar.'})`);
      }
    }
    async function concluir({copias}){
      lotesMarcados.clear();
      try{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,currentView);}catch{}
      toast(`${lotes.length*copias===1?'1 etiqueta registrada':`${lotes.length*copias} etiquetas registradas`} em ${lotes.length===1?'1 lote':`${lotes.length} lotes`}.`);
    }
  }
  function formularioDeProduto(produto){
    const editando=Boolean(produto),regras=produto?._regras&&Object.keys(produto._regras).length?produto._regras:null,draft=creationDraft();
    const categoriaAtual=produto?.category&&produto.category!=='Produto'?produto.category:'';
    const chips=categoriasDoPortal().map(c=>`<label class="et-chip-radio"><input type="radio" name="category" value="${escapeHtml(c)}" ${c===categoriaAtual?'checked':''}><span>${escapeHtml(c)}</span></label>`).join('');
    const linhas=PRAZOS_SUGERIDOS.map(([k,rotulo,q,u,on])=>{const r=regras?regras[k]:null,ativo=regras?Boolean(r):on,qtd=r?.quantidade??q,un=String(r?.unidade??u).toUpperCase();
      return `<div class="prazo-linha"><label class="prazo-marca"><input type="checkbox" name="usa_${k}" ${ativo?'checked':''}><span>${rotulo}</span></label><input name="prazo_${k}" type="number" min="1" max="36500" step="1" value="${escapeHtml(String(qtd))}" aria-label="Prazo de ${rotulo.toLowerCase()}"><select name="unidade_${k}" aria-label="Unidade do prazo de ${rotulo.toLowerCase()}"><option value="DIAS" ${un==='DIAS'?'selected':''}>dias</option><option value="HORAS" ${un==='HORAS'?'selected':''}>horas</option></select></div>`;}).join('');
    const fields=`${field('Nome do produto','name','text','Ex.: Molho bolonhesa',true,'maxlength="160"',produto?.name||'')}${editando?'':selectField('Unidade','unit',unitNames('validades'))}`
      +`<fieldset class="form-fieldset"><legend>Categoria</legend><div class="et-filtros">${chips}</div>${field('Ou uma categoria nova','newCategory','text','Ex.: Saladas',false,'maxlength="60"')}</fieldset>`
      +`<fieldset class="form-fieldset"><legend>Como é guardado e por quanto tempo</legend>${linhas}<small class="field-hint">Prazos sugeridos para implantação; a responsável técnica confirma. A validade da etiqueta sai daqui.</small></fieldset>`
      +(editando?'':'<label class="prazo-marca"><input type="checkbox" name="another"><span>Abrir outro cadastro depois de salvar</span></label>');
    openForm({title:editando?'Editar produto':'Novo produto',kicker:'Produção',submit:'Salvar produto',fields,onSubmit:async f=>{
      const name=String(f.get('name')||'').trim();if(name.length<3)throw new Error('O nome precisa ter pelo menos 3 caracteres.');
      const categoria=(String(f.get('newCategory')||'').trim()||String(f.get('category')||'')).slice(0,60)||null;
      const regrasNovas={};
      for(const [k,rotulo] of PRAZOS_SUGERIDOS){
        if(!f.get(`usa_${k}`))continue;
        const q=Number(f.get(`prazo_${k}`));if(!Number.isInteger(q)||q<1||q>36500)throw new Error(`Informe o prazo de ${rotulo.toLowerCase()} em número inteiro, de 1 a 36500.`);
        const un=f.get(`unidade_${k}`)==='HORAS'?'HORAS':'DIAS';
        regrasNovas[k]={quantidade:q,unidade:un,base:k==='DESCONGELAMENTO'?'FIM_DO_DESCONGELAMENTO':'MANIPULACAO',venceNoFimDoDia:un==='DIAS',normaReferencia:null,observacao:null};
      }
      if(!['RESFRIADO','CONGELADO','AMBIENTE'].some(k=>regrasNovas[k]))throw new Error('Marque pelo menos uma forma de guardar: resfriado, congelado ou ambiente.');
      if(!account){data.products.push({name,category:categoria||'Produto',unit:f.get('unit'),_regras:regrasNovas});persist();render();toast('Produto adicionado à prévia.');return;}
      if(editando){await saveAccountChange({entity:'produto',recordId:produto._recordId,type:'atualizacao',version:produto._version,body:{id:produto._recordId,unidadeId:produto._unitId,nome:name,categoria,ativo:true,regras:regrasNovas},success:'Produto atualizado.'});return;}
      const unit=unitRecord(f.get('unit')),id=draft.id;
      await saveAccountChange({entity:'produto',recordId:id,body:{id,unidadeId:unit.id,nome:name,categoria,ativo:true,regras:regrasNovas},success:'Produto salvo no catálogo.'});
      if(f.get('another'))setTimeout(()=>formularioDeProduto(null),350);
    }});
  }
  // Ação avulsa da prévia: id fora da série numérica A-<NC>, que é a das ações nascidas de ocorrências.
  function newActionId(){let id;do id=`A-${uuid().slice(3)}`;while(data.actions.some(item=>item.id===id));return id;}
  function openActionForm(values={}) {
    openForm({title:values.title?'Atualizar ação':'Criar ação corretiva',kicker:values.id||'Plano de ação',submit:values.title?'Registrar verificação':'Criar ação',fields:`${field('O que precisa ser feito','title','text','Descrição objetiva',true,'',values.title||'')}<div class="grid-two">${selectField('Unidade','unit',unitNames(),values.unit||unitNames()[0])}${selectField('Responsável','person',scopedPeople().map(p=>p.name),values.person||currentPerson().name)}</div><div class="grid-two">${field('Prazo','due','date',isoToday,true,'',values.due||isoToday)}${selectField('Etapa','status',['Pendente','Em andamento','Em verificação','Concluída'],values.status||'Pendente')}</div>${field('Referência da ocorrência','source','text','NC #042',false,'',values.source||'')}<label class="field-label">Registro da verificação<textarea name="notes" placeholder="O que foi verificado e qual foi o resultado?"></textarea></label>`,hint:'Neste protótipo, a alteração fica salva apenas no navegador e não gera uma trilha auditável.',onSubmit:async f=>{
      const title=f.get('title').trim();if(title.length<4)throw new Error('Descreva a ação com ao menos 4 caracteres.');
      const rec={id:values.id||newActionId(),title,unit:f.get('unit'),person:f.get('person'),due:f.get('due'),status:f.get('status'),source:f.get('source')||'Ação avulsa'};
      if(values.id)data.actions=data.actions.map(i=>i.id===values.id?rec:i);else data.actions.unshift(rec);
      if(values.source?.startsWith('NC #')){const issueId=values.source.slice(4);data.issues=data.issues.map(i=>i.id===issueId?{...i,status:rec.status}:i);}
      persist();render();toast(values.id?'Etapa atualizada nesta prévia.':'Ação criada nesta prévia.');
    }});
  }
  function openCorrectiveAction(recordId) {
    const issue=data.issues.find(item=>item._recordId===recordId);
    if(!account||!issue)return;
    const stage=issue._actionStatus||'PENDENTE';
    const manager=['Responsável técnica','Nutricionista'].includes(accountRole());
    if(accountRole()==='Cliente'||stage==='CONCLUIDA'||(stage==='EM_VERIFICACAO'&&!manager)){
      const readTitle=stage==='CONCLUIDA'?'concluído':stage==='EM_VERIFICACAO'?'aguarda verificação':'em acompanhamento';
      dialog.innerHTML=`<div class="dialog-head"><div><span>${escapeHtml(issue.source)} · ${escapeHtml(issue.unit)}</span><h2 id="dialog-title">Plano ${readTitle}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form"><p><b>Ocorrência:</b> ${escapeHtml(issue.title)}</p><p><b>Situação:</b> ${escapeHtml(issue.status)}</p><p><b>Ação:</b> ${escapeHtml(issue._actionText||'Ainda não definida')}</p>${window.BopraPlano5W2H?.resumo(issue)||''}<p><b>Execução:</b> ${escapeHtml(issue._execution||'Aguardando registro')}</p><p><b>Resultado:</b> ${escapeHtml(issue._efficacy==='EFICAZ'?'Eficaz':issue._efficacy==='NAO_EFICAZ'?'Não eficaz':'Aguardando verificação')}</p><p><b>Verificação:</b> ${escapeHtml(issue._verification||'Aguardando verificação técnica')}</p><button class="button button-secondary button-small" type="button" data-action="close-dialog">Fechar</button></div>`;
      dialog.showModal();return;
    }
    let title,submit,fields,hint,onSubmit;
    if(stage==='PENDENTE'){
      title='Definir ação corretiva';submit='Iniciar ação';
      fields=`${field('Ação necessária','action','text','Descreva o que deve ser feito',true,'maxlength="2000"',issue._actionText||'')}<div class="grid-two">${field('Responsável pela execução','owner','text','Nome da pessoa responsável',true,'maxlength="160"',issue.person||'')}${field('Prazo','due','date','',true,'',issue.due||plusDays(today,7))}</div>${window.BopraPlano5W2H?.campos(issue,{podeCusto:account.canSeeCosts===true})||''}`;
      hint='A ação fica vinculada à ocorrência e inicia em andamento.';
      onSubmit=async f=>{const action=f.get('action').trim(),owner=f.get('owner').trim(),due=f.get('due');if(action.length<4)throw new Error('Descreva a ação corretiva com pelo menos 4 caracteres.');if(owner.length<3)throw new Error('Informe quem vai executar a correção.');if(!due)throw new Error('Defina um prazo para correção.');const plano=window.BopraPlano5W2H?.ler(f,{podeCusto:account.canSeeCosts===true})||{};await saveAccountChange({entity:'nao_conformidade',recordId:issue._recordId,type:'atualizacao',version:issue._version,body:{unidadeId:issue._unitId,acaoCorretiva:action,responsavel:owner,prazoIso:due,situacaoAcao:'EM_ANDAMENTO',...plano},success:'Ação corretiva atribuída e registrada na trilha.'});};
    }else if(stage==='EM_ANDAMENTO'){
      title='Registrar execução';submit='Enviar para verificação';
      fields=`<p class="dialog-hint"><b>Ação:</b> ${escapeHtml(issue._actionText||issue.title)} · <b>Prazo:</b> ${formatDate(issue.due)}</p>${window.BopraPlano5W2H?.resumo(issue)||''}<label class="field-label">O que foi feito?<textarea name="execution" required minlength="4" maxlength="2000" placeholder="Descreva a correção realizada"></textarea></label>`;
      hint='O registro da execução encaminha a ocorrência para verificação de eficácia.';
      onSubmit=async f=>{const execution=f.get('execution').trim();if(execution.length<4)throw new Error('Descreva o que foi executado.');await saveAccountChange({entity:'nao_conformidade',recordId:issue._recordId,type:'atualizacao',version:issue._version,body:{unidadeId:issue._unitId,execucaoDescricao:execution,execucaoEmMillis:Date.now(),situacaoAcao:'EM_VERIFICACAO'},success:'Execução registrada. A ocorrência aguarda verificação de eficácia.'});};
    }else if(stage==='EM_VERIFICACAO'){
      title='Verificar eficácia';submit='Registrar verificação';
      fields=`<p class="dialog-hint"><b>Ação:</b> ${escapeHtml(issue._actionText||issue.title)}<br><b>Execução:</b> ${escapeHtml(issue._execution||'Sem descrição sincronizada')}</p>${window.BopraPlano5W2H?.resumo(issue)||''}${selectChoiceField('Resultado','outcome',[{value:'EFICAZ',label:'Eficaz · concluir ocorrência'},{value:'NAO_EFICAZ',label:'Não eficaz · devolver para execução'}])}<label class="field-label">Evidência da verificação<textarea name="verification" required minlength="4" maxlength="2000" placeholder="O que foi conferido e qual foi o resultado?"></textarea></label>`;
      hint='Somente a responsável técnica ou nutricionista conclui uma ocorrência após conferir a correção.';
      onSubmit=async f=>{const verification=f.get('verification').trim(),effective=f.get('outcome')==='EFICAZ',now=Date.now();if(verification.length<4)throw new Error('Descreva como a eficácia foi verificada.');await saveAccountChange({entity:'nao_conformidade',recordId:issue._recordId,type:'atualizacao',version:issue._version,body:{unidadeId:issue._unitId,resultadoEficacia:effective?'EFICAZ':'NAO_EFICAZ',verificacaoDescricao:verification,verificacaoEmMillis:now,situacaoAcao:effective?'CONCLUIDA':'EM_ANDAMENTO',fechada:effective,fechadaEmMillis:effective?now:null},success:effective?'Eficácia confirmada. A ocorrência foi concluída e auditada.':'Ação devolvida para execução. A ocorrência continua aberta.'});};
    }else{toast('A etapa desta ação não é reconhecida. Atualize os dados da organização.','error');return;}
    openForm({title,kicker:`${issue.source} · Plano de ação`,submit,fields,hint,onSubmit});
  }
  function openMemberAccess(id){
    const member=data.team.find(person=>person.id===id);
    if(!account?.canManageUnits||!member?.editableAccess)return;
    if(!data.units.length){toast('Cadastre uma unidade antes de configurar acessos.');return;}
    const modules=[['validades','Validades e lotes'],['visitas','Visitas e checklists'],['temperaturas','Temperaturas'],['documentos','Documentos'],['equipe','Equipe'],['fichas','Fichas técnicas'],['rotulagem','Rotulagem'],['agenda','Agenda']];
    const initial=activeUnitId!=='all'?activeUnitId:data.units[0].id;
    let operationId=randomUuid(),lastBody='';
    openForm({title:'Configurar acesso por unidade',kicker:member.name,submit:'Salvar acesso',
      fields:`<p>${escapeHtml(member.name)} · ${escapeHtml(member.role)}</p>${selectRecordsField('Unidade','unit',data.units,{selected:initial,text:unit=>`${unit.name} · ${unit.city}`})}${selectChoiceField('Vínculo nesta unidade','active',[{value:'true',label:'Ativo'},{value:'false',label:'Sem acesso'}])}<fieldset><legend>Módulos disponíveis</legend>${modules.map(([value,label])=>`<label style="display:block;margin:8px 0"><input type="checkbox" name="module" value="${value}"> ${label}</label>`).join('')}</fieldset>`,
      hint:'O perfil da pessoa permanece o cadastrado. Cliente continua somente leitura. Alterações são auditadas e passam a valer nas próximas consultas ao servidor; dados já disponíveis offline podem permanecer no aparelho até a atualização.',
      onSubmit:async form=>{
        const unitId=String(form.get('unit')),active=form.get('active')==='true',selected=form.getAll('module');
        if(!data.units.some(unit=>unit.id===unitId))throw new Error('Selecione uma unidade válida.');
        if(active&&!selected.length)throw new Error('Selecione ao menos um módulo para ativar o vínculo.');
        const existing=(member.grants||[]).find(grant=>grant.unitId===unitId);
        const body={usuarioId:id,unidadeId:unitId,versaoBase:existing?.version||0,modulos:active?selected:[],ativo:active};
        const serialized=JSON.stringify(body);if(lastBody&&lastBody!==serialized)operationId=randomUuid();lastBody=serialized;
        await api.saveAccess({...body,operacaoId:operationId});
        try{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,'team');toast('Acesso atualizado e registrado na auditoria.');}
        catch{toast('Acesso salvo. Recarregue a página para atualizar a lista.','error');}
      }
    });
    const form=dialog.querySelector('form');
    function populate(){const grant=(member.grants||[]).find(item=>item.unitId===form.elements.unit.value);form.elements.active.value=grant?.active?'true':'false';for(const input of form.querySelectorAll('[name="module"]'))input.checked=Boolean(grant?.modules?.includes(input.value));}
    form.elements.unit.addEventListener('change',populate);populate();
  }
  // Aprovação da ação corretiva pela gestão (item 10): aguardando, aprovada ou devolvida.
  function approvalLine(t){
    if(!t.decision)return '';
    const when=t.decisionAt?` · ${escapeHtml(new Date(t.decisionAt).toLocaleString('pt-BR'))}`:'';
    if(t.decision==='APROVADA')return `<span class="approval-state">${pill('Ação aprovada')}<small>por ${escapeHtml(t.decisionBy||'gestão')}${when}</small></span>`;
    if(t.decision==='DEVOLVIDA')return `<span class="approval-state">${pill('Ação devolvida')}<small>${escapeHtml(t.decisionReason)} · ${escapeHtml(t.decisionBy||'gestão')}${when}</small></span>`;
    return `<span class="approval-state">${pill('Aguardando aprovação')}${account?.canManageUnits?`<span class="approval-actions">${button('Aprovar ação',`temperature-approve:${t._recordId}`,true)}${button('Devolver',`temperature-return:${t._recordId}`,true)}</span>`:''}</span>`;
  }
  async function decideTemperatureAction(id,decision){
    const item=inScope(data.temperatures).find(row=>row._recordId===id);
    if(!item||!account?.canManageUnits||item.decision!=='AGUARDANDO')return;
    const save=async reason=>{await api.reviewAction(item._recordId,item._reviewVersion||0,decision,reason);try{enterAccount(account,await recarregarSnapshot(),currentView);}catch{}
      toast(decision==='APROVADA'?'Ação aprovada. A leitura sai das pendências.':'Ação devolvida. A equipe vê o motivo e registra uma nova medição com a nova ação.');};
    if(decision==='APROVADA'){try{await save(null);}catch(error){toast(error.message||'Não foi possível aprovar.','error');}return;}
    openForm({title:'Devolver ação corretiva',kicker:`${item.unit} · ${item.equipment}`,submit:'Devolver à equipe',
      fields:`<p>Ação registrada: <b>${escapeHtml(item.correction)}</b></p><label class="field-label">O que precisa ser feito?<textarea name="reason" required minlength="3" maxlength="300" placeholder="Ex.: transferir os alimentos para outra câmara e medir de novo em 30 minutos"></textarea></label>`,
      hint:'A leitura e a ação registradas não mudam: são a evidência. A equipe vê o motivo e registra uma nova medição com a nova ação, que volta para a sua aprovação.',
      onSubmit:async form=>{const reason=String(form.get('reason')||'').trim();if(reason.length<3)throw new Error('Explique em poucas palavras o que precisa ser feito.');await save(reason);}});
  }
  function openTemperatureAction(id){
    const item=inScope(data.temperatures).find(row=>row._recordId===id);
    if(!item||item.correction||!account?.writeUnitsByModule?.temperaturas?.includes(item._unitId))return;
    openForm({title:'Registrar ação corretiva',kicker:`${item.unit} · ${item.equipment}`,submit:'Registrar ação',
      fields:`<p>Leitura registrada: <b>${escapeHtml(item.value)} °C</b> · ${escapeHtml(item.status)}</p><label class="field-label">O que foi feito?<textarea name="description" required minlength="4" maxlength="2000" placeholder="Descreva a medida adotada e o acompanhamento realizado"></textarea></label>`,
      hint:'A ação terá seu nome e horário registrados. A leitura original permanece no histórico. Para acompanhar a temperatura após a correção, registre uma nova medição.',
      onSubmit:async form=>{
        const description=String(form.get('description')||'').trim();
        if(description.length<4)throw new Error('Descreva a ação com pelo menos 4 caracteres.');
        await saveAccountChange({entity:'medicao',recordId:id,type:'atualizacao',version:item._version,
          body:{unidadeId:item._unitId,acaoCorretiva:description,acaoCorretivaEmMillis:Date.now()},success:'Ação corretiva registrada no histórico da medição.'});
      }
    });
  }
  function openEquipmentEditor(id=''){
    if(!account?.canManageUnits)return;
    const item=id?inScope(data.equipment).find(row=>row.id===id):null;
    if(id&&!item)return;
    const recordId=id||randomUuid();
    openForm({title:item?'Editar equipamento':'Cadastrar equipamento',kicker:'Temperaturas',submit:'Salvar equipamento',
      fields:`${item?`<p>Unidade: ${escapeHtml(item.unit)}</p>`:selectRecordsField('Unidade','unit',scopedUnits(),{text:unit=>`${unit.name} · ${unit.city}`})}${field('Nome','name','text','Ex.: Câmara fria 01',true,'maxlength="160"',item?.name||'')}<div class="grid-two">${field('Mínimo (°C)','minimum','number','',true,'min="-100" max="300" step="0.1"',item?.minimum??'')}${field('Máximo (°C)','maximum','number','',true,'min="-100" max="300" step="0.1"',item?.maximum??'')}</div><fieldset><legend>Turnos obrigatórios</legend>${[['MANHA','Manhã'],['TARDE','Tarde'],['NOITE','Noite']].map(([value,label])=>`<label><input type="checkbox" name="shift" value="${value}" ${(item?.shifts||[]).includes(value)?'checked':''}> ${label}</label>`).join('')}</fieldset>${selectChoiceField('Situação','active',[{value:'true',label:'Ativo'},{value:'false',label:'Inativo'}],item?.active===false?'false':'true')}`,
      hint:'Defina a faixa aplicável à operação. Alterações valem para novas medições; os resultados já registrados permanecem no histórico. Equipamentos inativos deixam de receber novas medições.',
      onSubmit:async form=>{
        const name=String(form.get('name')||'').trim(),minimum=Number(form.get('minimum')),maximum=Number(form.get('maximum')),shifts=form.getAll('shift');
        if(name.length<2)throw new Error('Informe o nome do equipamento.');
        if(!Number.isFinite(minimum)||!Number.isFinite(maximum)||minimum>maximum||minimum< -100||maximum>300)throw new Error('Informe uma faixa válida, com mínimo menor ou igual ao máximo.');
        if(!shifts.length)throw new Error('Selecione ao menos um turno obrigatório.');
        const unitId=item?.unitId||String(form.get('unit'));
        if(!scopedUnits().some(unit=>unit.id===unitId))throw new Error('Selecione uma unidade disponível.');
        await saveAccountChange({entity:'equipamento',recordId,type:item?'atualizacao':'criacao',version:item?item._version:0,body:{id:recordId,unidadeId:unitId,nome:name,minimo:minimum,maximo:maximum,turnos:shifts,ativo:form.get('active')==='true'},success:'Equipamento salvo com faixa e turnos obrigatórios.'});
      }
    });
  }
  function openAccountUnit(id='') {
    if(!account?.canManageUnits)return;
    const unit=id?data.units.find(item=>item.id===id):null;
    if(id&&!unit)return;
    const unitId=id||randomUuid();
    let operationId=randomUuid(),lastPayload='';
    const segments=[['cozinha_industrial','Cozinha industrial'],['restaurante','Restaurante'],['alimentacao_escolar','Alimentação escolar'],['hospital','Hospital'],['padaria','Padaria'],['hotelaria','Hotelaria'],['rede','Rede'],['catering','Catering']].map(([value,label])=>({value,label}));
    // Fusos, CNPJ e UF seguem o país da empresa (api/src/paises.js).
    const countryZones=Array.isArray(account.region?.fusos)&&account.region.fusos.length?[...account.region.fusos]:null;
    const zones=countryZones||['America/Sao_Paulo','America/Manaus','America/Cuiaba','America/Rio_Branco','America/Noronha','America/Belem','America/Fortaleza','America/Recife','America/Bahia','America/Porto_Velho','America/Boa_Vista','America/Campo_Grande','America/Maceio','America/Araguaina','America/Santarem','America/Eirunepe'];
    if(unit?.timeZone&&!zones.includes(unit.timeZone))zones.push(unit.timeZone);
    const states=['','AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
    openForm({title:unit?'Editar cadastro da unidade':'Adicionar unidade à organização',kicker:'Unidades',submit:'Salvar unidade',
      fields:`${field('Nome da unidade','name','text','Nome da operação',true,'maxlength="160"',unit?.name||'')}${selectChoiceField('Segmento','segment',segments,unit?.segment||'restaurante')}${hasService('cnpj')?field('CNPJ (opcional)','cnpj','text','14 dígitos',false,'maxlength="18"',unit?.cnpj||''):''}${hasService('uf')?`<div class="grid-two">${field('Município','municipality','text','Cidade',false,'maxlength="120"',unit?.municipality||'')}${selectChoiceField('UF','state',states.map(value=>({value,label:value||'Não informada'})),unit?.stateCode||'',{optional:true})}</div>`:field('Município','municipality','text','Cidade',false,'maxlength="120"',unit?.municipality||'')}${field('Responsável local','responsible','text','Nome do contato na unidade',false,'maxlength="160"',unit?.localResponsible||'')}${selectChoiceField('Fuso horário','zone',zones.map(value=>({value,label:value.replace(/^(America|Pacific)\//,'').replace('Argentina/','').replaceAll('_',' ')})),unit?.timeZone||zones[0])}`,
      hint:'O cadastro pertence à organização conectada e será registrado na trilha de auditoria. A equipe da cozinha só terá acesso após receber um vínculo com a unidade.',
      onSubmit:async form=>{
        const name=String(form.get('name')||'').trim(),cnpj=String(form.get('cnpj')||'').replace(/[.\/\-\s]/g,'');
        if(name.length<2)throw new Error('Informe um nome com pelo menos 2 caracteres.');
        if(cnpj&&!/^\d{14}$/.test(cnpj))throw new Error('Informe os 14 dígitos do CNPJ ou deixe o campo vazio.');
        // Dígitos verificadores (o servidor confere igual, em api/src/cnpj.js); o CNPJ já gravado e não alterado passa.
        const dv=n=>{const s=[...n].reverse().reduce((t,d,i)=>t+Number(d)*(2+i%8),0)%11;return s<2?0:11-s;};
        if(cnpj&&cnpj!==(unit?.cnpj||'')&&(/^(\d)\1{13}$/.test(cnpj)||dv(cnpj.slice(0,12))!==Number(cnpj[12])||dv(cnpj.slice(0,13))!==Number(cnpj[13])))throw new Error('CNPJ inválido: os dígitos verificadores não conferem. Confira o número ou deixe o campo vazio.');
        const body={nome:name,segmento:form.get('segment'),cnpj,municipio:String(form.get('municipality')||'').trim(),uf:form.get('state')||'',responsavel:String(form.get('responsible')||'').trim(),fuso:form.get('zone')};
        const serialized=JSON.stringify(body);
        if(lastPayload&&serialized!==lastPayload)operationId=randomUuid();
        lastPayload=serialized;
        await api.saveUnit({id:unitId,operacaoId:operationId,versaoBase:unit?unit._version:0,dados:body});
        try{const snapshot=await recarregarSnapshot();enterAccount(account,snapshot,'units');toast(unit?'Cadastro da unidade atualizado.':'Unidade cadastrada na organização.');}
        catch{toast('Unidade salva. Recarregue a página para atualizar a lista.','error');}
      }
    });
  }
  // Visita encerrada fora da janela de 90 dias: as respostas vêm do histórico (entidade=resposta_de_visita).
  async function buscarRespostasDaVisita(visit){
    const de=/^\d{4}-\d{2}-\d{2}$/.test(visit._date||'')?visit._date:somarDiasIso(isoToday,-399);
    const ate=diasEntre(de,isoToday)>400?somarDiasIso(de,400):isoToday;
    let cursor,respostas=[];
    do{
      const pagina=await api.loadRecords({entidade:'resposta_de_visita',visita:visit._recordId,de,ate,limite:500,cursor});
      respostas=respostas.concat(Array.isArray(pagina?.itens)?pagina.itens:[]);cursor=pagina?.proximoCursor||undefined;
    }while(cursor);
    visit.answers=respostas;visit._respostasForaDaJanela=false;
  }
  function openVisitDetails(recordId){
    const visit=data.routines.find(item=>item._recordId===recordId);
    if(!account||!visit)return;
    if(visit._respostasForaDaJanela){
      dialog.innerHTML=`<div class="dialog-head"><div><span>${escapeHtml(visit.unit)} · ${escapeHtml(formatDate(visit._date))}</span><h2 id="dialog-title">${escapeHtml(visit.name)}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form" aria-busy="true"><p class="muted">Buscando as respostas desta visita no histórico…</p></div>`;
      if(!dialog.open)dialog.showModal();
      buscarRespostasDaVisita(visit).then(()=>{if(dialog.open){dialog.close();openVisitDetails(recordId);}},failure=>{const body=dialog.querySelector('.dialog-form');if(body){body.removeAttribute('aria-busy');body.innerHTML=`<p role="alert">${escapeHtml(failure?.message||'Não foi possível buscar as respostas.')}</p>`;}});
      return;
    }
    const answers=Array.isArray(visit.answers)?visit.answers:[];
    const checklistItems=window.BopraModelosRegras?.semOcultos(visit,visitChecklistItems(visit))||visitChecklistItems(visit);
    const answeredIds=new Set(answers.map(item=>item.itemId));
    const pendingCount=checklistItems.filter(item=>!answeredIds.has(item.id)).length;
    const groups=new Map();
    for(const answer of answers){const section=answer.extra?'Itens extras':answer.section||'Itens do roteiro';if(!groups.has(section))groups.set(section,[]);groups.get(section).push(answer);}
    const content=[...groups].map(([section,items])=>`<section class="visit-answer-section"><h3>${escapeHtml(section)}</h3>${items.map(answer=>{
      const respondedAt=Number(answer.respondedAt);
      const answeredAt=Number.isFinite(respondedAt)&&respondedAt?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(respondedAt)):'';
      const attachmentCount=Math.max(0,Number(answer.attachmentCount)||0);
      const attachmentText=attachmentCount?`${attachmentCount} arquivo${attachmentCount===1?'':'s'} anexado${attachmentCount===1?'':'s'} · abra o app para consultar.`:'Sem anexos.';
      const editButton=visit.status==='Em andamento'&&canEditVisitAnswers(visit)?`<button class="inline-link" type="button" data-action="visit-answer-edit:${escapeHtml(visit._recordId)}:${escapeHtml(answer.itemId)}">Editar resposta</button>`:'';
      return `<article class="visit-answer"><div class="visit-answer-top"><div><b>${escapeHtml(answer.itemTitle||answer.itemId||'Item do roteiro')}</b>${answer.itemTitle&&answer.itemId?`<small>${escapeHtml(answer.itemId)}</small>`:''}</div><div class="visit-answer-actions">${pill(answer.response||'Sem resposta')}${editButton}</div></div>${answer.value?`<p><b>${escapeHtml(answer.itemType==='numero'?'Valor medido':answer.itemType==='multipla_escolha'?'Opção':answer.itemType==='sim_nao'?'Resposta':'Registro')}:</b> ${escapeHtml(answer.itemType==='numero'?String(answer.value).replace('.',','):answer.itemType==='sim_nao'?({sim:'Sim',nao:'Não'})[answer.value]||answer.value:answer.value)}</p>`:''}${answer.comment?`<p>${escapeHtml(answer.comment)}</p>`:'<p class="visit-answer-empty">Sem observação registrada.</p>'}<div class="visit-answer-meta"><span>${escapeHtml(attachmentText)}</span>${answeredAt?`<time>${escapeHtml(answeredAt)}</time>`:''}</div></article>`;
    }).join('')}</section>`).join('');
    const fillButton=visit.status==='Em andamento'&&checklistItems.length&&canEditVisitAnswers(visit)?`<button class="button button-primary button-small" type="button" data-action="visit-answer-new:${escapeHtml(visit._recordId)}">Preencher ou corrigir item</button>${visit._dono?`<button class="button button-secondary button-small" type="button" data-action="visit-extra-new:${escapeHtml(visit._recordId)}">Acrescentar item extra</button>`:''}`:'';
    const emptyMessage=checklistItems.length?'Nenhuma resposta sincronizada. Use “Preencher ou corrigir item” para registrar o primeiro resultado.':'Esta visita ainda não tem respostas sincronizadas. O roteiro desta unidade continua disponível no aplicativo Android.';
    dialog.innerHTML=`<div class="dialog-head"><div><span>${escapeHtml(visit.unit)} · ${escapeHtml(formatDate(visit._date))} ${escapeHtml(visit.time||'')}</span><h2 id="dialog-title">${escapeHtml(visit.name)}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form visit-detail-body"><div class="visit-detail-summary"><span>${pill(visit.status)}</span><span>${answers.length} ${answers.length===1?'resposta registrada':'respostas registradas'}</span>${checklistItems.length?`<span>${pendingCount} ${pendingCount===1?'item pendente':'itens pendentes'}</span>`:''}<span>Responsável: ${escapeHtml(visit.person||'—')}</span>${visit._roteiroVersao?`<span>Modelo versão ${escapeHtml(String(visit._roteiroVersao))}</span>`:''}</div>${window.BopraRotinas?.localizacao(visit)||''}${window.BopraModelosRegras?.faixaDaVisita(visit)||''}${fillButton?`<div class="visit-detail-actions">${fillButton}<small>Não conformidades precisam de foto; anexe a evidência no Android antes de encerrar a visita.</small></div>`:''}${content||`<p class="empty-state">${escapeHtml(emptyMessage)}</p>`}<p class="dialog-hint">A consulta e o envio de anexos permanecem disponíveis no aplicativo Android.</p><div class="dialog-actions"><button class="button button-secondary button-small" type="button" data-action="close-dialog">Fechar</button></div></div>`;
    dialog.showModal();
  }
  function canEditVisitAnswers(visit){return Boolean(account&&visit?._canEditResponses===true);}
  function openVisitAnswerEditor(visitId,itemId=''){
    const visit=data.routines.find(item=>item._recordId===visitId);
    if(!visit||visit.status!=='Em andamento'||!canEditVisitAnswers(visit))return;
    let items=window.BopraModelosRegras?.semOcultos(visit,visitChecklistItems(visit))||visitChecklistItems(visit);
    const answers=Array.isArray(visit.answers)?visit.answers:[];
    const answerById=new Map(answers.map(answer=>[answer.itemId,answer]));
    if(itemId){
      const existing=answerById.get(itemId);
      if(existing){
        const catalogItem=items.find(item=>item.id===itemId);
        items=[catalogItem||{id:existing.itemId,section:existing.section,title:existing.itemTitle,criterion:'',order:existing.order||0,type:existing.itemType||'conformidade',faixa:null,opcoes:[],naoConformeQuando:'nao',permiteNaoSeAplica:true,extra:Boolean(existing.extra)}];
      }
    }
    if(!items.length){toast('O roteiro sincronizado não está disponível para preenchimento no portal.','error');return;}
    const selectedId=itemId||items.find(item=>!answerById.has(item.id))?.id||items[0].id;
    const initialAnswer=answerById.get(selectedId),initialItem=items.find(item=>item.id===selectedId)||items[0];
    const itemOptions=items.map(item=>{const answer=answerById.get(item.id),state=answer?` · ${answer.response}`:' · Pendente';return `<option value="${escapeHtml(item.id)}" ${item.id===selectedId?'selected':''}>${item.extra?'Extra ':''}${String(item.order).padStart(2,'0')} · ${escapeHtml(item.title)}${escapeHtml(state)}</option>`;}).join('');
    const prompt=item=>`<div class="visit-checklist-prompt"><span>${escapeHtml(item.extra?'Item extra desta visita':item.section||'Checklist')}</span><b>${escapeHtml(item.title||'Item do roteiro')}</b>${item.criterion?`<p>${escapeHtml(item.criterion)}</p>`:''}${window.BopraOrientacao?.bloco(item.referencia)||''}${item.extra?'':window.BopraModelosRegras?.avisoDoItem(visit,item.id,templateById(visit._roteiroId)?.corpo.itens)||''}</div>`;
    const fields=`<label class="field-label">Item do roteiro<select name="itemId" data-visit-item required>${itemOptions}</select></label><div data-visit-prompt>${prompt(initialItem)}</div><div data-visit-response style="display:grid;gap:12px">${answerControls(initialItem,initialAnswer)}</div><label class="field-label">Observação<textarea name="comment" maxlength="2000" placeholder="Contexto, medida adotada ou detalhe verificado">${escapeHtml(initialAnswer?.comment||'')}</textarea></label>`;
    openForm({title:initialAnswer?'Editar resposta do checklist':'Responder item do checklist',kicker:`${visit.unit} · ${visit.name}`,submit:'Salvar resposta',fields,hint:'O resultado é salvo online com versão e trilha de auditoria. Anexos e encerramento da visita continuam no aplicativo Android.',onSubmit:async form=>{
      const selectedItemId=String(form.get('itemId')||''),selectedItem=items.find(item=>item.id===selectedItemId),existing=answerById.get(selectedItemId);
      const comment=String(form.get('comment')||'').trim();
      if(!selectedItem)throw new Error('Selecione um item do roteiro.');
      const {resposta,valor}=answerFromForm(selectedItem,form,existing);
      if(comment.length>2000)throw new Error('A observação aceita até 2.000 caracteres.');
      const body={visitaId:visitId,itemId:selectedItemId,resposta,valor,comentario:comment,respondidoEmMillis:Date.now()};
      if(!existing)body.anexos=[];
      await saveAccountChange({entity:'resposta_de_visita',recordId:selectedItemId,type:'atualizacao',version:existing?existing._version:0,body,success:existing?'Resposta corrigida e registrada na trilha de auditoria.':'Resposta salva e registrada na trilha de auditoria.'});
    }});
    const form=dialog.querySelector('#record-form'),selector=form?.elements.itemId;
    selector?.addEventListener('change',()=>{
      const selectedItem=items.find(item=>item.id===selector.value),existing=answerById.get(selector.value);
      if(!selectedItem)return;
      dialog.querySelector('[data-visit-prompt]').innerHTML=prompt(selectedItem);
      dialog.querySelector('[data-visit-response]').innerHTML=answerControls(selectedItem,existing);
      form.elements.comment.value=existing?.comment||'';
      dialog.querySelector('#dialog-title').textContent=existing?'Editar resposta do checklist':'Responder item do checklist';
    });
  }
  // Modelos de visita (docs/contrato-modelos-de-visita.md). O snapshot traz
  // data.roteiros = [{id, versao (versão do registro), atualizadoEm, corpo, vigente}];
  // o modelo do sistema (RDC 216) vem sempre, somente leitura.
  const TEMPLATE_STATUS={rascunho:'Rascunho',publicado:'Publicado',arquivado:'Arquivado'};
  const TEMPLATE_TYPES=[{value:'conformidade',label:'Conforme / não conforme'},{value:'sim_nao',label:'Sim / não'},{value:'numero',label:'Número com faixa'},{value:'texto',label:'Texto'},{value:'multipla_escolha',label:'Múltipla escolha'},{value:'foto',label:'Foto obrigatória'}];
  const TEMPLATE_SEGMENTS=[{value:'',label:'Todos os segmentos'},{value:'COZINHA_INDUSTRIAL',label:'Cozinha industrial'},{value:'RESTAURANTE',label:'Restaurante'},{value:'ALIMENTACAO_ESCOLAR',label:'Alimentação escolar'},{value:'HOSPITAL',label:'Hospital'},{value:'PADARIA',label:'Padaria'},{value:'HOTELARIA',label:'Hotelaria'},{value:'REDE',label:'Rede ou franquia'},{value:'CATERING',label:'Catering'}];
  function visitTemplates(){return (data.roteiros||[]).filter(item=>item&&item.corpo&&typeof item.id==='string');}
  function templateById(id){return visitTemplates().find(item=>item.id===id)||null;}
  function canManageTemplates(){return Boolean(account?.canManageTemplates);}
  function templateStatus(template){return template.vigente?'Publicado · vigente':TEMPLATE_STATUS[template.corpo.situacao]||'Sem situação';}
  function renderVisitTemplates(){
    const templates=visitTemplates(),manage=canManageTemplates();
    const order={publicado:0,rascunho:1,arquivado:2};
    const sorted=[...templates].sort((a,b)=>Number(b.corpo.doSistema===true)-Number(a.corpo.doSistema===true)||(order[a.corpo.situacao]??3)-(order[b.corpo.situacao]??3)||String(a.corpo.nome).localeCompare(String(b.corpo.nome),'pt-BR')||(b.corpo.versao||1)-(a.corpo.versao||1));
    const cards=sorted.map(template=>{
      const body=template.corpo,system=body.doSistema===true,items=Array.isArray(body.itens)?body.itens:[],blocks=new Set(items.map(item=>item.bloco)).size;
      const actions=[button('Ver itens',`template-detail:${template.id}`,true)];
      if(manage){
        if(!system&&body.situacao==='rascunho')actions.push(button('Editar rascunho',`template-edit:${template.id}`,true),button('Publicar',`template-publish:${template.id}`,true),button('Excluir rascunho',`template-delete:${template.id}`,true));
        if(!system&&template.vigente)actions.push(button('Criar nova versão',`template-version:${template.id}`,true));
        if(!system&&body.situacao==='publicado')actions.push(button('Arquivar',`template-archive:${template.id}`,true));
        if(!system&&body.situacao==='arquivado')actions.push(button('Desarquivar',`template-unarchive:${template.id}`,true));
        actions.push(button('Duplicar',`template-duplicate:${template.id}`,true));
      }
      return `<article class="record-card" data-template="${escapeHtml(template.id)}"><div class="record-card-head"><span class="status-pill status-info">${system?'Modelo do sistema':'Modelo da organização'}</span>${pill(templateStatus(template))}</div><h2>${escapeHtml(body.nome||'Modelo de visita')}</h2><p>Versão ${escapeHtml(String(body.versao||1))} · ${items.length} ${items.length===1?'item':'itens'} em ${blocks} ${blocks===1?'bloco':'blocos'}</p><div class="record-card-foot" style="flex-wrap:wrap;justify-content:flex-start">${actions.join('')}</div></article>`;
    }).join('');
    return `<section class="card card-pad" style="margin-bottom:14px"><div class="card-heading"><div><span class="card-kicker">Checklists · roteiros de visita</span><h2>Modelos de visita</h2></div>${manage?button('Novo modelo','template-new'):''}</div><p class="muted" style="margin:0 0 12px;font-size:12.5px">Só modelos publicados e vigentes aparecem ao iniciar uma visita. Publicado não muda: para alterar, crie uma nova versão. Visitas antigas continuam ligadas à versão usada.</p><div class="record-grid">${cards||'<p class="empty-state">Nenhum modelo disponível.</p>'}</div></section>`;
  }
  function openTemplateDetail(id){
    const template=templateById(id);if(!template)return;
    const body=template.corpo,items=[...(body.itens||[])].sort((a,b)=>a.ordem-b.ordem),types=Object.fromEntries(TEMPLATE_TYPES.map(item=>[item.value,item.label]));
    const groups=new Map();for(const item of items){if(!groups.has(item.bloco))groups.set(item.bloco,[]);groups.get(item.bloco).push(item);}
    const content=[...groups].map(([block,list])=>`<section class="visit-answer-section"><h3>${escapeHtml(block)}</h3>${list.map(item=>`<article class="visit-answer"><div class="visit-answer-top"><div><b>${String(item.ordem).padStart(2,'0')} · ${escapeHtml(item.titulo)}</b><small>${escapeHtml(types[item.tipo||'conformidade']||'Conforme / não conforme')}${item.tipo==='numero'&&item.faixa?` · ${item.faixa.minimo??'—'} a ${item.faixa.maximo??'—'} ${escapeHtml(item.faixa.unidade||'')}`:''}${item.normaReferencia?` · ${escapeHtml(item.normaReferencia)}`:''}</small></div>${pill(({ALTA:'Gravidade alta',MEDIA:'Gravidade média',BAIXA:'Gravidade baixa'})[item.gravidadePadrao]||'Gravidade média')}</div><p>${escapeHtml(item.texto)}</p>${window.BopraOrientacao?.bloco(item.referencia)||''}${window.BopraModelosRegras?.resumoDoItem(item,items)||''}</article>`).join('')}</section>`).join('');
    dialog.innerHTML=`<div class="dialog-head"><div><span>${escapeHtml(templateStatus(template))} · versão ${escapeHtml(String(body.versao||1))}</span><h2 id="dialog-title">${escapeHtml(body.nome)}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form visit-detail-body">${content}<div class="dialog-actions"><button class="button button-secondary button-small" type="button" data-action="close-dialog">Fechar</button></div></div>`;
    dialog.showModal();
  }
  // Uma linha do editor por item. Os campos do tipo ficam ocultos quando não se
  // aplicam e só são lidos para o tipo escolhido.
  function templateItemRow(index,item={},blocks=[]){
    const tipo=item.tipo||'conformidade',opcoes=Array.isArray(item.opcoes)?item.opcoes:[];
    const typeChoices=TEMPLATE_TYPES.map(choice=>`<option value="${choice.value}" ${choice.value===tipo?'selected':''}>${escapeHtml(choice.label)}</option>`).join('');
    const severity=['MEDIA','ALTA','BAIXA'].map(value=>`<option value="${value}" ${value===(item.gravidadePadrao||'MEDIA')?'selected':''}>${({ALTA:'Alta',MEDIA:'Média',BAIXA:'Baixa'})[value]}</option>`).join('');
    return `<fieldset class="recipe-editor-row" data-template-row="${index}" data-item-id="${escapeHtml(item.id||randomUuid())}" style="margin:0"><legend class="card-kicker" data-template-legend>Item ${index+1}</legend>
      <div class="grid-two"><label class="field-label">Bloco<input name="block${index}" list="template-blocks" maxlength="120" value="${escapeHtml(item.bloco||'')}" placeholder="Ex.: Armazenamento"></label><label class="field-label">Título<input name="title${index}" maxlength="160" value="${escapeHtml(item.titulo||'')}" placeholder="Ex.: Temperatura da câmara"></label></div>
      <label class="field-label">Texto do item<textarea name="text${index}" maxlength="2000" placeholder="O que deve ser verificado">${escapeHtml(item.texto||'')}</textarea></label>
      <div class="grid-two"><label class="field-label">Tipo de resposta<select name="type${index}" data-template-type>${typeChoices}</select></label><label class="field-label">Gravidade padrão<select name="severity${index}">${severity}</select></label></div>
      <div class="grid-three" data-type-fields="numero" ${tipo==='numero'?'':'hidden'}><label class="field-label">Mínimo<input name="min${index}" inputmode="decimal" value="${escapeHtml(item.faixa?.minimo??'')}"></label><label class="field-label">Máximo<input name="max${index}" inputmode="decimal" value="${escapeHtml(item.faixa?.maximo??'')}"></label><label class="field-label">Unidade de medida<input name="measure${index}" maxlength="20" value="${escapeHtml(item.faixa?.unidade||'')}" placeholder="°C"></label></div>
      <div class="grid-two" data-type-fields="multipla_escolha" ${tipo==='multipla_escolha'?'':'hidden'}><label class="field-label">Opções conformes (uma por linha)<textarea name="okOptions${index}">${escapeHtml(opcoes.filter(option=>option.conforme).map(option=>option.rotulo).join('\n'))}</textarea></label><label class="field-label">Opções não conformes (uma por linha)<textarea name="badOptions${index}">${escapeHtml(opcoes.filter(option=>!option.conforme).map(option=>option.rotulo).join('\n'))}</textarea></label></div>
      <div data-type-fields="sim_nao" ${tipo==='sim_nao'?'':'hidden'}><label class="field-label">Não conforme quando a resposta for<select name="whenBad${index}"><option value="nao" ${item.naoConformeQuando==='sim'?'':'selected'}>Não</option><option value="sim" ${item.naoConformeQuando==='sim'?'selected':''}>Sim</option></select></label></div>
      <label class="field-label">Norma de referência<input name="norm${index}" maxlength="200" value="${escapeHtml(item.normaReferencia||'')}" placeholder="Opcional"></label>
      <div class="grid-two"><label class="field-label" style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="photo${index}" style="min-width:0;height:auto" ${item.exigeFotoQuandoNaoConforme===false?'':'checked'}>Foto obrigatória quando não conforme</label><label class="field-label" style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="na${index}" style="min-width:0;height:auto" ${item.permiteNaoSeAplica===false?'':'checked'}>Permite “não se aplica”</label></div>
      ${window.BopraOrientacao?.campo(index,item)||''}
      ${window.BopraModelosRegras?.camposDoItem(index,item)||''}
      <div class="dialog-actions" style="justify-content:flex-start"><button class="button button-secondary button-small" type="button" data-template-move="up" aria-label="Subir item ${index+1}">↑ Subir</button><button class="button button-secondary button-small" type="button" data-template-move="down" aria-label="Descer item ${index+1}">↓ Descer</button><button class="button button-secondary button-small" type="button" data-template-remove aria-label="Remover item ${index+1}">Remover</button></div></fieldset>`;
  }
  function readTemplateItems(form){
    const rows=[...form.querySelectorAll('[data-template-row]')],items=[],decimal=value=>{const text=String(value||'').trim().replace(',','.');if(!text)return null;if(!/^-?[0-9]+(\.[0-9]+)?$/.test(text))throw new Error('Use números como 4 ou 4,5 na faixa.');return Number(text);};
    if(!rows.length)throw new Error('Inclua pelo menos um item no modelo.');
    if(rows.length>300)throw new Error('Um modelo aceita até 300 itens.');
    const titlesByBlock=new Map();
    rows.forEach((row,position)=>{
      const index=row.dataset.templateRow,get=name=>String(form.elements[`${name}${index}`]?.value??'').trim(),label=`Item ${position+1}`;
      const bloco=get('block'),titulo=get('title'),texto=get('text'),tipo=get('type')||'conformidade';
      if(!bloco||!titulo||!texto)throw new Error(`${label}: preencha bloco, título e texto.`);
      const key=`${bloco.toLowerCase()}|${titulo.toLowerCase()}`;if(titlesByBlock.has(key))throw new Error(`${label}: já existe um item com este título no bloco ${bloco}.`);titlesByBlock.set(key,true);
      const item={id:row.dataset.itemId,ordem:position+1,bloco,titulo,texto,tipo,exigeFotoQuandoNaoConforme:form.elements[`photo${index}`].checked,gravidadePadrao:get('severity')||'MEDIA',normaReferencia:get('norm')||null,permiteNaoSeAplica:form.elements[`na${index}`].checked};
      if(tipo==='numero'){
        const minimo=decimal(get('min')),maximo=decimal(get('max'));
        if(minimo===null&&maximo===null)throw new Error(`${label}: informe o mínimo, o máximo ou os dois.`);
        if(minimo!==null&&maximo!==null&&minimo>maximo)throw new Error(`${label}: o mínimo não pode passar do máximo.`);
        item.faixa={minimo,maximo,unidade:get('measure')||null};
      }
      if(tipo==='multipla_escolha'){
        const lines=name=>get(name).split('\n').map(value=>value.trim()).filter(Boolean);
        item.opcoes=[...lines('okOptions').map(rotulo=>({rotulo,conforme:true})),...lines('badOptions').map(rotulo=>({rotulo,conforme:false}))];
        if(item.opcoes.length<2||item.opcoes.length>20)throw new Error(`${label}: a múltipla escolha precisa de 2 a 20 opções.`);
        if(new Set(item.opcoes.map(option=>option.rotulo)).size!==item.opcoes.length)throw new Error(`${label}: as opções não podem se repetir.`);
        if(item.opcoes.some(option=>option.rotulo.length>120))throw new Error(`${label}: cada opção aceita até 120 caracteres.`);
      }
      if(tipo==='sim_nao')item.naoConformeQuando=get('whenBad')==='sim'?'sim':'nao';
      window.BopraModelosRegras?.lerItem(form,index,item);
      window.BopraOrientacao?.ler(form,index,item,label);
      items.push(item);
    });
    window.BopraModelosRegras?.validarModelo(items);
    return items;
  }
  // mode: novo, duplicar (ids novos, versão 1, origemId), editar (rascunho) ou versao (versão + 1, mesmos ids).
  function openTemplateEditor(mode,sourceId=''){
    if(!canManageTemplates()){toast('Seu perfil não pode editar modelos de visita.');return;}
    const source=sourceId?templateById(sourceId):null;
    if(sourceId&&!source){toast('Este modelo não está mais disponível. Atualize a página.');return;}
    const base=source?.corpo||{};
    const items=(mode==='novo'?[{}]:[...(base.itens||[])].sort((a,b)=>a.ordem-b.ordem).map(item=>mode==='duplicar'?{...item,id:randomUuid()}:item));
    if(mode==='duplicar')window.BopraModelosRegras?.remapear(base.itens,items);
    const blocks=[...new Set(visitTemplates().flatMap(template=>(template.corpo.itens||[]).map(item=>item.bloco)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const titles={novo:'Novo modelo de visita',duplicar:'Duplicar modelo de visita',editar:'Editar rascunho do modelo',versao:'Nova versão do modelo'};
    const name=mode==='duplicar'?`Cópia de ${base.nome||'modelo'}`.slice(0,160):base.nome||'';
    const draft=creationDraft(),recordId=mode==='editar'?source.id:draft.id;
    let counter=items.length;
    const fields=`${field('Nome do modelo','name','text','Ex.: Câmaras frias e recebimento',true,'minlength="3" maxlength="160"',name)}<div class="grid-two">${selectChoiceField('Segmento','segment',TEMPLATE_SEGMENTS,base.segmento||'').replace(' required>','>')}${selectChoiceField('Ao salvar','situation',[{value:'rascunho',label:'Guardar como rascunho'},{value:'publicado',label:'Publicar agora'}],'rascunho')}</div>${mode==='versao'?`<div class="callout">Versão ${escapeHtml(String((base.versao||1)+1))} substitui a versão ${escapeHtml(String(base.versao||1))}. Os itens que não mudarem continuam comparáveis entre visitas.</div>`:''}${window.BopraModelosRegras?.explicacao()||''}<datalist id="template-blocks">${blocks.map(block=>`<option value="${escapeHtml(block)}"></option>`).join('')}</datalist><div class="recipe-editor" data-template-items>${items.map((item,index)=>templateItemRow(index,item,blocks)).join('')}</div><button class="button button-secondary button-small" type="button" data-template-add>Adicionar item</button>`;
    openForm({title:titles[mode],kicker:'Checklists · modelos de visita',submit:'Salvar modelo',fields,hint:'Publicado não muda: depois de publicar, alterações viram uma nova versão. Somente modelos publicados aparecem ao iniciar uma visita.',onSubmit:async form=>{
      const nome=String(form.get('name')||'').trim();if(nome.length<3||nome.length>160)throw new Error('O nome precisa ter entre 3 e 160 caracteres.');
      const itens=readTemplateItems(dialog.querySelector('#record-form'));
      const segmento=String(form.get('segment')||'')||null,situacao=form.get('situation')==='publicado'?'publicado':'rascunho';
      if(mode==='editar'){await saveAccountChange({entity:'roteiro',recordId,type:'atualizacao',version:source.versao,body:{nome,segmento,situacao,itens},success:situacao==='publicado'?'Modelo publicado.':'Rascunho do modelo salvo.'});return;}
      const body={id:recordId,nome,segmento,versao:mode==='versao'?(base.versao||1)+1:1,substituiVersao:mode==='versao'?source.id:null,
        origemId:mode==='duplicar'?source.id:mode==='versao'?(base.origemId??null):null,situacao,doSistema:false,itens};
      await saveAccountChange({entity:'roteiro',recordId,body,success:situacao==='publicado'?'Modelo publicado e disponível no check-in.':'Modelo salvo como rascunho.'});
    }});
    const form=dialog.querySelector('#record-form'),list=form.querySelector('[data-template-items]');
    const renumber=()=>list.querySelectorAll('[data-template-row]').forEach((row,position)=>{row.querySelector('[data-template-legend]').textContent=`Item ${position+1}`;});
    form.querySelector('[data-template-add]').addEventListener('click',()=>{
      const last=list.querySelector('[data-template-row]:last-of-type'),block=last?String(form.elements[`block${last.dataset.templateRow}`]?.value||''):'';
      list.insertAdjacentHTML('beforeend',templateItemRow(counter,{bloco:block},blocks));counter++;renumber();
      list.lastElementChild.querySelector('input[name^="title"]')?.focus();
    });
    list.addEventListener('change',event=>{
      if(!event.target.matches('[data-template-type]'))return;
      const row=event.target.closest('[data-template-row]');
      row.querySelectorAll('[data-type-fields]').forEach(node=>{node.hidden=node.dataset.typeFields!==event.target.value;});
    });
    list.addEventListener('click',event=>{
      const row=event.target.closest('[data-template-row]');if(!row)return;
      if(event.target.matches('[data-template-remove]')){if(list.querySelectorAll('[data-template-row]').length===1){toast('O modelo precisa de pelo menos um item.');return;}row.remove();renumber();return;}
      const move=event.target.dataset.templateMove;
      if(move==='up'&&row.previousElementSibling)row.parentNode.insertBefore(row,row.previousElementSibling);
      if(move==='down'&&row.nextElementSibling)row.parentNode.insertBefore(row.nextElementSibling,row);
      if(move){renumber();event.target.focus();}
    });
    window.BopraModelosRegras?.ligarEditor(form,list);
  }
  async function changeTemplateStatus(id,situacao){
    const template=templateById(id);
    if(!template||template.corpo.doSistema||!canManageTemplates()){toast('Este modelo não pode ser alterado.');return;}
    const messages={publicado:template.corpo.situacao==='arquivado'?'Modelo desarquivado e disponível de novo.':'Modelo publicado e disponível no check-in.',arquivado:'Modelo arquivado. Visitas antigas continuam legíveis.'};
    try{await saveAccountChange({entity:'roteiro',recordId:id,type:'atualizacao',version:template.versao,body:{situacao},success:messages[situacao]});}
    catch(error){toast(error.message||'O servidor recusou a alteração do modelo.','error');}
  }
  async function deleteTemplateDraft(id){
    const template=templateById(id);
    if(!template||template.corpo.situacao!=='rascunho'||!canManageTemplates()){toast('Só rascunhos podem ser excluídos.');return;}
    if(!window.confirm(`Excluir o rascunho “${template.corpo.nome}”? Esta ação não pode ser desfeita.`))return;
    try{await saveAccountChange({entity:'roteiro',recordId:id,type:'exclusao',version:template.versao,body:{},success:'Rascunho excluído.'});}
    catch(error){toast(error.message||'O servidor recusou a exclusão.','error');}
  }
  // Itens da visita no formato do editor de respostas: os do modelo da visita, na
  // ordem do modelo, seguidos dos itens extras daquela visita.
  function visitChecklistItems(visit){
    const template=templateById(visit?._roteiroId);
    const toItem=(item,extra)=>({id:item.id,section:item.bloco,title:item.titulo,criterion:item.texto,order:Number(item.ordem)||0,type:item.tipo||'conformidade',faixa:item.faixa||null,opcoes:Array.isArray(item.opcoes)?item.opcoes:[],naoConformeQuando:item.naoConformeQuando||'nao',permiteNaoSeAplica:item.permiteNaoSeAplica!==false,referencia:typeof item.referencia==='string'?item.referencia:'',extra});
    const items=[...(template?.corpo.itens||[])].sort((a,b)=>a.ordem-b.ordem).map(item=>toItem(item,false));
    const extras=(Array.isArray(visit?._itensExtras)?visit._itensExtras:[]).slice().sort((a,b)=>a.ordem-b.ordem).map(item=>toItem(item,true));
    return [...items,...extras];
  }
  function openExtraItemForm(visitId){
    const visit=data.routines.find(item=>item._recordId===visitId);
    if(!visit||visit.status!=='Em andamento'||!visit._dono||!canEditVisitAnswers(visit)){toast('Só quem abriu a visita acrescenta itens extras enquanto ela está aberta.');return;}
    const current=Array.isArray(visit._itensExtras)?visit._itensExtras:[],draft=creationDraft();
    openForm({title:'Acrescentar item extra',kicker:`${visit.unit} · ${visit.name}`,submit:'Acrescentar item',fields:`${field('Título','title','text','Ex.: Ralo entupido',true,'maxlength="160"')}<label class="field-label">Descrição<textarea name="text" maxlength="2000" required placeholder="O que foi observado fora do roteiro"></textarea></label>${selectChoiceField('Tipo de resposta','type',[{value:'conformidade',label:'Conforme / não conforme'},{value:'texto',label:'Texto'}])}`,hint:'O item extra fica só nesta visita e no relatório. Ele não entra na nota.',onSubmit:async form=>{
      const titulo=String(form.get('title')||'').trim(),texto=String(form.get('text')||'').trim();
      if(!titulo||!texto)throw new Error('Preencha título e descrição.');
      const item={id:draft.id,ordem:current.length+1,bloco:'Itens extras',titulo,texto,tipo:form.get('type')==='texto'?'texto':'conformidade',exigeFotoQuandoNaoConforme:false,gravidadePadrao:'MEDIA',normaReferencia:null,permiteNaoSeAplica:true};
      await saveAccountChange({entity:'visita',recordId:visitId,type:'atualizacao',version:visit._version,body:{unidadeId:visit._unitId,itensExtras:[...current,item]},success:'Item extra acrescentado à visita.'});
    }});
  }
  // Campos de resposta pelo tipo do item, e a resposta que o servidor espera para
  // cada valor (mesma tabela do contrato; o servidor confere de novo).
  function answerControls(item,answer){
    const na=item.permiteNaoSeAplica,naChecked=answer?.responseCode==='NAO_SE_APLICA'||answer?.response==='Não se aplica';
    const naBox=na&&item.type!=='conformidade'?`<label class="field-label" style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="notApplicable" style="min-width:0;height:auto" ${naChecked?'checked':''}>Não se aplica</label>`:'';
    const value=answer?.value??'';
    if(item.type==='conformidade'){
      const choices=[{value:'',label:'Selecione o resultado'},{value:'CONFORME',label:'Conforme'},{value:'NAO_CONFORME',label:'Não conforme'},...(na?[{value:'NAO_SE_APLICA',label:'Não se aplica'}]:[])];
      return selectChoiceField('Resultado','response',choices,answer?.responseCode||({'Conforme':'CONFORME','Não conforme':'NAO_CONFORME','Não se aplica':'NAO_SE_APLICA'})[answer?.response]||'');
    }
    // O "não se aplica" dispensa a escolha: estes campos não são obrigatórios no navegador.
    if(item.type==='sim_nao')return `${selectChoiceField('Resposta','value',[{value:'',label:'Selecione a resposta'},{value:'sim',label:'Sim'},{value:'nao',label:'Não'}],value).replace(' required>','>')}${naBox}`;
    if(item.type==='numero'){const unit=item.faixa?.unidade||'';const range=`Faixa conforme: ${item.faixa?.minimo??'sem mínimo'} a ${item.faixa?.maximo??'sem máximo'} ${unit}`.trim();return `${field(`Valor medido${unit?` (${unit})`:''}`,'value','text','Ex.: 4,5',false,'inputmode="decimal" maxlength="64"',String(value).replace('.',','))}<p class="dialog-hint" style="margin:0">${escapeHtml(range)}</p>${naBox}`;}
    if(item.type==='multipla_escolha')return `${selectChoiceField('Opção','value',[{value:'',label:'Selecione a opção'},...item.opcoes.map(option=>({value:option.rotulo,label:`${option.rotulo}${option.conforme?'':' · não conforme'}`}))],value).replace(' required>','>')}${naBox}`;
    if(item.type==='texto')return `<label class="field-label">Registro<textarea name="value" maxlength="2000" placeholder="O que foi verificado">${escapeHtml(value)}</textarea></label>${naBox}`;
    return `<div class="callout">A foto deste item é anexada pelo aplicativo. No portal, registre só a observação${na?' ou marque “não se aplica”':''}.</div>${naBox}`;
  }
  function answerFromForm(item,form,answer){
    if(form.get('notApplicable')==='on'){if(!item.permiteNaoSeAplica)throw new Error('Este item não aceita “não se aplica”.');return {resposta:'NAO_SE_APLICA',valor:null};}
    const value=String(form.get('value')??'').trim();
    switch(item.type){
      case 'conformidade':{const response=String(form.get('response')||'');if(!['CONFORME','NAO_CONFORME',...(item.permiteNaoSeAplica?['NAO_SE_APLICA']:[])].includes(response))throw new Error('Selecione um resultado válido para o item.');return {resposta:response,valor:null};}
      case 'sim_nao':if(!['sim','nao'].includes(value))throw new Error('Responda sim ou não.');return {resposta:value===item.naoConformeQuando?'NAO_CONFORME':'CONFORME',valor:value};
      case 'numero':{const text=value.replace(',','.');if(!/^-?[0-9]+(\.[0-9]+)?$/.test(text))throw new Error('Informe o valor medido, como 4 ou 4,5.');const number=Number(text),{minimo=null,maximo=null}=item.faixa||{};return {resposta:(minimo===null||number>=minimo)&&(maximo===null||number<=maximo)?'CONFORME':'NAO_CONFORME',valor:text};}
      case 'multipla_escolha':{const option=item.opcoes.find(entry=>entry.rotulo===value);if(!option)throw new Error('Selecione uma das opções.');return {resposta:option.conforme?'CONFORME':'NAO_CONFORME',valor:option.rotulo};}
      case 'texto':if(!value)throw new Error('Escreva o registro do item.');if(value.length>2000)throw new Error('O registro aceita até 2.000 caracteres.');return {resposta:'REGISTRADO',valor:value};
      default:if(!answer?.attachmentCount)throw new Error('Este item exige foto: anexe pelo aplicativo ou marque “não se aplica”.');return {resposta:'REGISTRADO',valor:null};
    }
  }
  async function archiveCatalogRecord(entity,recordId){
    const list=entity==='insumo'?data.insumos:data.fichas,record=(list||[]).find(item=>(item._recordId||item.id)===recordId);
    if(!record||!account?.canManageUnits){toast('Este registro não pode ser arquivado nesta sessão.');return;}
    const archived=!record.archived,label=entity==='insumo'?'Insumo':'Ficha técnica';
    try{await saveAccountChange({entity,recordId,type:'atualizacao',version:record._version,body:{unidadeId:record._unitId,arquivado:archived},success:archived?`${label} arquivado. Ele some das listas de escolha e continua legível onde já foi usado.`:`${label} reativado.`});}
    catch(error){toast(error.message||'O servidor recusou o arquivamento.','error');}
  }
  function productionSheet(ficha, portions) {
    const production=ficha.production,ratio=portions/ficha.portionCount;
    const number=value=>Number.isFinite(value)?new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3}).format(value):'—';
    const measures={GRAMA:'g',QUILO:'kg',MILILITRO:'ml',LITRO:'L',UNIDADE:'un.'};
    const storage={RESFRIADO:'Resfriado',CONGELADO:'Congelado',AMBIENTE:'Ambiente',DESCONGELAMENTO:'Descongelamento'};
    return `<article class="production-sheet"><header><span>BOPRA · FOLHA DE PRODUÇÃO</span><h2>${escapeHtml(ficha.name)}</h2><p>${escapeHtml(ficha.unit)} · versão ${escapeHtml(ficha.recipeVersion||1)}</p></header>
      <dl class="production-summary"><div><dt>Porções planejadas</dt><dd>${number(portions)}</dd></div><div><dt>Rendimento proporcional</dt><dd>${number(Number(production.yieldValue)*ratio)} ${escapeHtml(measures[production.yieldUnit]||production.yieldUnit||'')}</dd></div><div><dt>Conservação</dt><dd>${escapeHtml(storage[production.storage]||'Não informada')}</dd></div><div><dt>Preparo / validade cadastrados</dt><dd>${production.preparationMinutes==null?'—':`${escapeHtml(production.preparationMinutes)} min`} / ${production.shelfDays==null?'—':`${escapeHtml(production.shelfDays)} dias`}</dd></div></dl>
      <h3>Ingredientes</h3><table><thead><tr><th>Insumo</th><th>Quantidade bruta</th><th>Fator de correção</th></tr></thead><tbody>${ficha.ingredients.map(item=>`<tr><td>${escapeHtml(item.name)}${item.resolved?'':' · insumo ausente'}${item.note?`<small>${escapeHtml(item.note)}</small>`:''}</td><td>${number(item.quantity*ratio)} ${escapeHtml(measures[item.measure]||item.measure)}</td><td>${number(item.factor||1)}</td></tr>`).join('')}</tbody></table>
      <h3>Modo de preparo</h3>${production.steps.length?`<ol>${production.steps.slice().sort((a,b)=>a.order-b.order).map(step=>`<li class="${step.critical?'production-critical':''}">${step.critical?'<strong>Ponto crítico</strong> · ':''}${escapeHtml(step.description)}</li>`).join('')}</ol>`:'<p>Modo de preparo não cadastrado.</p>'}
      <h3>Utensílios</h3><p>${production.utensils.map(escapeHtml).join(', ')||'Não cadastrados.'}</p><p class="production-note">Quantidades proporcionais à receita de ${number(ficha.portionCount)} porções. O tempo de preparo e a validade permanecem os cadastrados.</p>
      <footer>Ficha ${escapeHtml(ficha.id)} · Emitida em ${escapeHtml(new Date().toLocaleString('pt-BR'))}<br>Produção: ____/____/________ · Responsável: ____________________</footer></article>`;
  }
  function openProductionSheet(id) {
    const ficha=inScope(data.fichas||[]).find(item=>item.id===id);
    if(!ficha?.production||!(ficha.portionCount>0)){toast('A ficha não tem dados suficientes para gerar a folha de produção.');return;}
    dialog.innerHTML=`<div class="dialog-head"><div><span>PRODUÇÃO</span><h2 id="dialog-title">Planejar preparo</h2></div><button class="dialog-close" type="button" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form"><label class="field-label">Porções a produzir<input type="number" min="1" max="1000000000" step="1" value="${escapeHtml(ficha.portionCount)}" data-production-portions></label><p role="status" data-production-error></p><div data-production-preview>${productionSheet(ficha,ficha.portionCount)}</div><button class="button button-primary" type="button" data-production-print>Imprimir / salvar PDF</button></div>`;
    const input=dialog.querySelector('[data-production-portions]'),preview=dialog.querySelector('[data-production-preview]'),print=dialog.querySelector('[data-production-print]');
    input.addEventListener('input',()=>{
      const count=Number(input.value),valid=Number.isInteger(count)&&count>=1&&count<=1000000000;
      print.disabled=!valid;
      dialog.querySelector('[data-production-error]').textContent=valid?'':'Informe um número inteiro de porções entre 1 e 1 bilhão.';
      preview.innerHTML=valid?productionSheet(ficha,count):'';
    });
    print.addEventListener('click',()=>{
      if(print.disabled)return;
      const sheet=document.createElement('section');sheet.id='production-print';sheet.innerHTML=preview.innerHTML;
      document.getElementById('production-print')?.remove();document.body.append(sheet);
      document.body.classList.add('printing-production');
      const cleanup=()=>{document.body.classList.remove('printing-production');sheet.remove();};
      window.addEventListener('afterprint',cleanup,{once:true});
      try{window.print();}catch(error){cleanup();toast('Não foi possível abrir a impressão.');}
    });
    dialog.showModal();
  }
  function openDocumentEditor(id=null) {
    const previous=id?inScope(data.documents).find(item=>item._recordId===id):null;
    const allowed=new Set(account?.writeUnitsByModule?.documentos||[]);
    if(!account?.writeModules?.documentos||(id&&(!previous||!allowed.has(previous._unitId)))){toast('Documento indisponível para alteração.');return;}
    const types=[['POP','Procedimento operacional (POP)'],['MANUAL_BOAS_PRATICAS','Manual de boas práticas'],['LAUDO_AGUA','Laudo de potabilidade'],['LAUDO_PRAGAS','Controle de pragas'],['LAUDO_LIMPEZA_CAIXA','Limpeza de caixas'],['ALVARA','Alvará sanitário'],['TREINAMENTO','Treinamento'],['OUTRO','Outro']].map(([value,label])=>({value,label}));
    const draft=creationDraft();
    openForm({title:previous?'Criar nova versão do documento':'Cadastrar documento',kicker:'Acervo',submit:'Salvar documento',
      fields:`${field('Título','title','text','Ex.: Procedimento de higienização',true,'minlength="3" maxlength="160"',previous?.name||'')}${previous?`<p>Unidade: ${escapeHtml(previous.unit)} · nova versão ${escapeHtml((previous.documentVersion||1)+1)}</p>`:selectRecordsField('Unidade','unit',scopedUnits().filter(unit=>allowed.has(unit.id)))}${selectChoiceField('Categoria','kind',types,previous?.kind||'POP')}<div class="grid-two">${field('Data de emissão','issued','date','',true,'',isoToday)}${field('Vencimento (opcional)','expires','date','',false,'','')}</div>`,
      hint:'Após salvar, abra os detalhes para anexar o PDF. Uma nova versão preserva o documento anterior e recebe seu próprio arquivo.',
      onSubmit:async form=>{
        const title=String(form.get('title')||'').trim(),issued=String(form.get('issued')),expires=String(form.get('expires')||'');
        const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value;
        if(title.length<3||title.length>160||!validDate(issued)||(expires&&(!validDate(expires)||expires<issued)))throw new Error('Confira título e datas. O vencimento não pode ser anterior à emissão.');
        const unitId=previous?._unitId||form.get('unit');if(!allowed.has(unitId))throw new Error('Selecione uma unidade autorizada.');
        const recordId=draft.id;
        await saveAccountChange({entity:'documento',recordId,body:{id:recordId,unidadeId:unitId,titulo:title,tipo:form.get('kind'),versao:(previous?.documentVersion||0)+1,emitidoEmIso:issued,venceEmIso:expires||null,substituiVersao:previous?._recordId||null},success:'Documento cadastrado. Abra os detalhes para anexar o PDF.'});
      }});
  }
  function openDocumentDetail(id) {
    const item=inScope(data.documents).find(document=>document._recordId===id);
    if(!item){toast('Este item não possui arquivo de documento sincronizado.');return;}
    const writable=account?.writeModules?.documentos===true&&account.writeUnitsByModule?.documentos?.includes(item._unitId);
    dialog.innerHTML=`<div class="dialog-head"><div><span>DOCUMENTOS · ${escapeHtml(item.version)}</span><h2 id="dialog-title">${escapeHtml(item.name)}</h2></div><button class="dialog-close" type="button" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form"><p>${escapeHtml(item.unit)} · ${escapeHtml(item.kind)} · ${escapeHtml(item.validity)}</p>${writable?button('Criar nova versão',`revise-document:${id}`,true):''}<p>${item.hasFile?escapeHtml(item.fileName):'Nenhum PDF vinculado a este documento.'}</p><p class="login-error" role="alert" data-document-error hidden></p><div data-document-download>${item.hasFile?'<button class="button button-secondary" type="button" data-document-link>Preparar download</button>':''}</div>${writable?'<form data-document-upload><label class="field-label">Anexar PDF · até 10 MB<input name="file" type="file" accept="application/pdf,.pdf" required></label><p>Um novo arquivo será vinculado ao documento. A alteração fica registrada no histórico.</p><button class="button button-primary" type="submit">Enviar e vincular PDF</button></form>':''}<button class="button button-secondary" type="button" data-action="close-dialog">Fechar</button></div>`;
    const error=dialog.querySelector('[data-document-error]');
    dialog.querySelector('[data-document-link]')?.addEventListener('click',async event=>{
      const button=event.currentTarget;button.disabled=true;error.hidden=true;
      try{
        const result=await api.downloadDocument(id),url=new URL(result.url);
        if(url.protocol!=='https:')throw new Error('O servidor não retornou um link seguro.');
        const link=document.createElement('a');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.className='button button-primary';link.textContent='Baixar PDF · link válido por 60 segundos';
        dialog.querySelector('[data-document-download] a')?.remove();
        dialog.querySelector('[data-document-download]').append(link);
        button.textContent='Gerar outro link';
      }catch(failure){error.textContent=failure.message;error.hidden=false;}
      finally{button.disabled=false;}
    });
    dialog.querySelector('[data-document-upload]')?.addEventListener('submit',async event=>{
      event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');
      button.disabled=true;error.hidden=true;
      try{
        const file=form.elements.file.files[0];if(!file)throw new Error('Selecione um PDF.');
        const uploaded=await api.uploadDocument(id,file);
        await saveAccountChange({entity:'documento',recordId:id,type:'atualizacao',version:item._version,
          body:{unidadeId:item._unitId,arquivoCaminho:uploaded.caminho,arquivoNome:uploaded.nome},success:'PDF vinculado ao documento e registrado no histórico.'});
        dialog.close();
      }catch(failure){error.textContent=failure.message;error.hidden=false;}
      finally{button.disabled=false;}
    });
    dialog.showModal();
  }
  function openAccountAppointment(id=null) {
    const item=id?inScope(data.appointments).find(row=>row.id===id):null;
    if(id&&!item){toast('Compromisso indisponível nesta unidade.');return;}
    const allowedUnits=new Set(account?.writeUnitsByModule?.agenda||[]);
    const editable=account?.writeModules?.agenda===true&&(!item||allowedUnits.has(item._unitId));
    if(!editable){
      if(!item){toast('Seu perfil não pode criar compromissos.');return;}
      dialog.innerHTML=`<div class="dialog-head"><div><span>AGENDA · ${escapeHtml(item.status)}</span><h2 id="dialog-title">${escapeHtml(item.title)}</h2></div><button class="dialog-close" type="button" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form"><p>${escapeHtml(item.unit)} · ${escapeHtml(item.person)}</p><p>${formatDate(item.date)} às ${escapeHtml(item.time)} · ${escapeHtml(item.duration)} minutos</p><p>${escapeHtml(item.type)}</p><button class="button button-secondary" type="button" data-action="close-dialog">Fechar</button></div>`;
      dialog.showModal();return;
    }
    const units=scopedUnits().filter(unit=>allowedUnits.has(unit.id));
    const people=data.team.filter(person=>person.id);
    const types=[{value:'VISITA_TECNICA',label:'Visita técnica'},{value:'REINSPECAO',label:'Reinspeção'},{value:'TREINAMENTO',label:'Treinamento'},{value:'IMPLANTACAO',label:'Implantação'}];
    const statuses=[{value:'AGENDADA',label:'Agendada'},{value:'CONFIRMADA',label:'Confirmada'},{value:'CONCLUIDA',label:'Concluída'},{value:'CANCELADA',label:'Cancelada'}];
    const draft=creationDraft();
    openForm({title:item?'Editar compromisso':'Adicionar compromisso',kicker:'Agenda',submit:'Salvar compromisso',
      fields:`${field('Descrição','title','text','Visita de acompanhamento',true,'minlength="3" maxlength="500"',item?.title||'')}${item?`<p>Unidade: ${escapeHtml(item.unit)}</p>`:selectRecordsField('Unidade','unit',units)}${selectRecordsField('Responsável','person',people,{selected:item?._personId||''})}<div class="grid-two">${field('Data','date','date','',true,'',item?.date||isoToday)}${field('Horário','time','time','',true,'',item?.time||'09:00')}</div>${field('Duração em minutos','duration','number','90',true,'min="1" max="1440" step="1"',item?.duration||90)}${selectChoiceField('Tipo','type',types,item?._type||'VISITA_TECNICA')}${selectChoiceField('Situação','status',statuses,item?._status||'AGENDADA')}`,
      hint:'A situação é registrada pela equipe. Passar da data prevista não conclui o compromisso.',
      onSubmit:async form=>{
        const title=String(form.get('title')||'').trim(),duration=Number(form.get('duration'));
        if(title.length<3||title.length>500||!Number.isInteger(duration)||duration<1||duration>1440)throw new Error('Confira a descrição e a duração do compromisso.');
        const unitId=item?._unitId||form.get('unit'),personId=form.get('person');
        if(!allowedUnits.has(unitId)||!people.some(person=>person.id===personId&&person.agendaUnitIds?.includes(unitId)))throw new Error('Selecione unidade e responsável disponíveis.');
        const date=String(form.get('date')),time=String(form.get('time'));
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time))throw new Error('Informe data e horário válidos.');
        const recordId=item?._recordId||draft.id;
        await saveAccountChange({entity:'compromisso',recordId,type:item?'atualizacao':'criacao',version:item?._version,
          body:{id:recordId,unidadeId:unitId,profissionalId:personId,quando:`${date}T${time}:00`,duracaoEmMinutos:duration,tipo:form.get('type'),situacao:form.get('status'),observacao:title},
          success:item?'Compromisso atualizado e registrado na trilha.':'Compromisso criado e registrado na trilha.'});
      }});
    const form=dialog.querySelector('form');
    const updatePeople=()=>{
      const unitId=item?._unitId||form.elements.unit.value,selected=form.elements.person.value;
      const eligible=people.filter(person=>person.agendaUnitIds?.includes(unitId));
      form.elements.person.innerHTML='<option value="">Selecione o responsável</option>'+eligible.map(person=>`<option value="${escapeHtml(person.id)}">${escapeHtml(person.name)}</option>`).join('');
      form.elements.person.value=eligible.some(person=>person.id===selected)?selected:'';
    };
    if(item)form.elements.person.value=item._personId;
    updatePeople();
    if(!item)form.elements.unit.addEventListener('change',updatePeople);
  }
  function openPasswordRecovery(reset=false) {
    if(demoOnly)return;
    const fields=reset?`${field('Nova senha','senha','password','12 caracteres, maiúscula, minúscula, número e símbolo',true,'autocomplete="new-password" minlength="12" maxlength="128"')}${field('Confirme a nova senha','confirmacao','password','Repita a senha',true,'autocomplete="new-password" minlength="12" maxlength="128"')}`:
      field('E-mail da conta','email','email','voce@empresa.com.br',true,'autocomplete="email" maxlength="254"',document.getElementById('login-email').value);
    dialog.innerHTML=`<div class="dialog-head"><div><span>ACESSO À CONTA</span><h2 id="dialog-title">${reset?'Definir nova senha':'Recuperar senha'}</h2></div><button class="dialog-close" type="button" data-action="close-dialog" aria-label="Fechar">×</button></div><form class="dialog-form">${fields}<p class="login-error" role="alert" data-recovery-error hidden></p><p role="status" data-recovery-status></p><div class="dialog-actions"><button class="button button-secondary" type="button" data-action="close-dialog">Voltar</button><button class="button button-primary" type="submit">${reset?'Salvar nova senha':'Enviar instruções'}</button></div></form>`;
    const form=dialog.querySelector('form'),submit=form.querySelector('[type="submit"]'),error=form.querySelector('[data-recovery-error]'),status=form.querySelector('[data-recovery-status]');
    form.addEventListener('submit',async event=>{
      event.preventDefault();error.hidden=true;status.textContent='';submit.disabled=true;
      try{
        if(!api)throw new Error('O serviço de acesso não está disponível. Recarregue a página.');
        let result;
        if(reset){
          if(!/^[A-Za-z0-9_-]{20,512}$/.test(recoveryToken))throw new Error('Link inválido. Volte e solicite uma nova recuperação.');
          const password=form.elements.senha.value;
          if(password!==form.elements.confirmacao.value)throw new Error('As senhas não conferem.');
          result=await api.resetPassword(recoveryToken,password);
          recoveryToken='';form.elements.senha.value='';form.elements.confirmacao.value='';
        }else result=await api.recoverPassword(form.elements.email.value);
        status.textContent=result.mensagem;
        for(const input of form.querySelectorAll('input'))input.disabled=true;
        submit.hidden=true;
        form.querySelector('[data-action="close-dialog"]').textContent='Voltar para entrar';
      }catch(failure){error.textContent=failure.message||'Não foi possível concluir. Tente novamente.';error.hidden=false;}
      finally{submit.disabled=false;}
    });
    dialog.showModal();
  }
  let subscriptionPlan=new URLSearchParams(location.search).get('plano');
  async function openSubscription(){
    if(!account?.canManageUnits)return;
    await window.SaniflowBilling.open({api,dialog,selectedPlan:subscriptionPlan,onUpdated:()=>{memberManager.invalidate();render();void refreshPlanBanner();}});
    subscriptionPlan=null;
  }
  // Ação que precisa de um módulo de área: carrega e segue; sem conexão, avisa.
  function comModulos(nomes,seguir){carregarModulos(nomes).then(seguir,failure=>toast(failure.message,'error'));}
  function handleAction(action) {
    refreshToday();
    if(memberManager.handle(action))return;
    if(action==='billing'){void openSubscription();return;}
    if(action.startsWith('show-more:')){showMore(action.slice(10));return;}
    if(action==='history-more:temperatures'){void carregarMaisHistorico();return;}
    if(action==='history-retry:temperatures'){historicoTemp={chave:'',itens:[],cursor:null,carregando:false,erro:''};refreshTemperatureResults();return;}
    if(action==='temperature-clear'){Object.assign(temperatureFilters,{equipment:'all',from:'',to:'',status:'all'});render('temperatures');return;}
    if(action==='export:temperatures'&&account){
      if(temperatureFilters.from&&temperatureFilters.to&&temperatureFilters.from>temperatureFilters.to){toast('Revise o período antes de exportar.','error');return;}
      if(periodoDoHistorico()?.longo){toast('Escolha um período de até 400 dias para exportar o histórico.','error');return;}
      // O arquivo leva o recorte inteiro: com período antigo, todas as páginas do histórico; sem período, o snapshot completo.
      const montar=periodoDoHistorico()?historicoTempCompleto().then(()=>filteredTemperatures()):comDadosCompletos(()=>filteredTemperatures());
      if(janela)toast('Preparando o arquivo com todas as medições do recorte…');
      montar.then(rows=>downloadCsv('bopra-temperaturas.csv',[
        ['Registro','Unidade','Equipamento','Data (America/Sao_Paulo)','Horário (America/Sao_Paulo)','Leitura (°C)','Mínimo histórico (°C)','Máximo histórico (°C)','Resultado','Responsável pela medição','Ação corretiva','Responsável pela ação','Data da ação (UTC)'],
        ...rows.map(item=>[item._recordId,item.unit,item.equipment,item.date,item.time,item.value??'',item.minimum??'',item.maximum??'',item.status,item.person,item.correction,item.correctionBy,
          item.correctionAt&&Number.isFinite(new Date(item.correctionAt).getTime())?new Date(item.correctionAt).toISOString():''])
      ])).catch(failure=>toast(failure?.message||'Não foi possível preparar o arquivo.','error'));return;
    }
    if(action==='export:disposals'&&account){
      dadosCompletosDaConta().then(completos=>{const rows=inScope(completos.disposals),costs=account.canSeeCosts;
      downloadCsv('bopra-baixas.csv',[
        ['Lote','Produto','Unidade','Data','Motivo','Conta como perda','Quantidade','Medida','Responsável','Observação',...(costs?['Custo registrado (R$)']:[])],
        ...rows.map(item=>[item.lot,item.product,item.unit,item.date,item.reason,item.isLoss?'Sim':'Não',item.quantity??'',item.measure,item.person,item.notes,...(costs?[item.cost??'']:[])])
      ]);}).catch(failure=>toast(failure?.message||'Não foi possível preparar o arquivo.','error'));return;
    }
    if(action==='new-document'){openDocumentEditor();return;}
    if(action.startsWith('revise-document:')){dialog.close();openDocumentEditor(action.slice('revise-document:'.length));return;}
    if(action==='recover-password'){openPasswordRecovery();return;}
    if(action.startsWith('production-sheet:')){openProductionSheet(action.slice('production-sheet:'.length));return;}
    if(action==='template-new'){openTemplateEditor('novo');return;}
    if(action.startsWith('template-detail:')){openTemplateDetail(action.slice('template-detail:'.length));return;}
    if(action.startsWith('template-edit:')){openTemplateEditor('editar',action.slice('template-edit:'.length));return;}
    if(action.startsWith('template-duplicate:')){openTemplateEditor('duplicar',action.slice('template-duplicate:'.length));return;}
    if(action.startsWith('template-version:')){openTemplateEditor('versao',action.slice('template-version:'.length));return;}
    if(action.startsWith('template-publish:')){void changeTemplateStatus(action.slice('template-publish:'.length),'publicado');return;}
    if(action.startsWith('template-unarchive:')){void changeTemplateStatus(action.slice('template-unarchive:'.length),'publicado');return;}
    if(action.startsWith('template-archive:')){void changeTemplateStatus(action.slice('template-archive:'.length),'arquivado');return;}
    if(action.startsWith('template-delete:')){void deleteTemplateDraft(action.slice('template-delete:'.length));return;}
    if(action.startsWith('visit-extra-new:')){dialog.close();openExtraItemForm(action.slice('visit-extra-new:'.length));return;}
    if(action.startsWith('archive-insumo:')){void archiveCatalogRecord('insumo',action.slice('archive-insumo:'.length));return;}
    if(action.startsWith('archive-ficha:')){void archiveCatalogRecord('ficha_tecnica',action.slice('archive-ficha:'.length));return;}
    if(action==='enter-demo'){enterDemo();return;}
    if(action==='sign-out'){if(account){api.signOut().then(()=>{clearAccount();portal.hidden=true;login.hidden=false;document.querySelector('.portal-footer>span').textContent='Bopra · Prévia interativa';history.replaceState(null,'',location.pathname);}).catch(()=>toast('Não foi possível encerrar a sessão com o servidor. Verifique a conexão e tente novamente.','error'));}else leaveDemo();return;}
    if(action==='menu'){const open=!document.body.classList.contains('menu-open');document.body.classList.toggle('menu-open',open);document.querySelector('[data-action="menu"]')?.setAttribute('aria-expanded',String(open));document.getElementById('sidebar-backdrop').hidden=!open;syncSidebar();if(open)document.querySelector('#sidebar a, #sidebar button')?.focus();return;}
    if(action.startsWith('label-lot:')){const id=action.slice('label-lot:'.length);comModulos(['qr','etiquetas'],()=>labelsManager.abrir(id));return;}
    if(action.startsWith('routine-')){rotinasManager.acao(action);return;}
    if(action.startsWith('maintenance:')){manutencaoManager.abrir(action.slice('maintenance:'.length));return;}
    if(action.startsWith('maintenance-ticket:')){manutencaoManager.abrirChamado(action.slice('maintenance-ticket:'.length));return;}
    if(action.startsWith('ocorrencia:')){ocorrenciasManager.abrir(action.slice('ocorrencia:'.length));go('ocorrencias');return;}
    if(action.startsWith('recall-lot:')){const id=action.slice('recall-lot:'.length);comModulos(MODULOS_DA_AREA.recall,()=>{recallManager.abrirLote(id);go('recall');});return;}
    if(action==='close-dialog'){dialog.close();return;}
    if(action==='export-data'){comModulos(['exportacao'],()=>dadosCompletosDaConta().then(()=>exportManager.open(),failure=>toast(failure?.message||'Não foi possível preparar os dados.','error')));return;}
    if(action.startsWith('visit-detail:')){openVisitDetails(action.slice('visit-detail:'.length));return;}
    if(action.startsWith('visit-answer-edit:')){const [,visitId,itemId]=action.split(':');dialog.close();openVisitAnswerEditor(visitId,itemId);return;}
    if(action.startsWith('visit-answer-new:')){dialog.close();openVisitAnswerEditor(action.slice('visit-answer-new:'.length));return;}
    if(action.startsWith('go:')){go(action.slice(3));return;}
    if(action.startsWith('open-unit:')){selectUnitContext(action.slice(10),'routines');return;}
    if(action==='workspace'&&account){document.querySelector('[data-unit-context]')?.focus();closeMenu();return;}
    if(action==='workspace'){toast(account?(account.organization?.nome||account.organization?.name||'Organização conectada'):'Consultoria Nutri+ é a organização fictícia desta prévia.');return;}
    if(action==='profile'){
      if(account){toast('Seu perfil e suas permissões são gerenciados pela organização.');return;}
      openForm({title:'Alternar perfil de demonstração',kicker:'Visualização local',submit:'Usar este perfil',fields:`${selectField('Pessoa e perfil','person',data.team.map(p=>p.name),currentPerson().name)}`,hint:'A seleção só oculta áreas na prévia. Não autentica pessoas nem protege dados; isso exige o backend.',onSubmit:async f=>{setSession(PERSON_KEY,f.get('person'));const destination=isAllowed(currentView)?currentView:'dashboard';render(destination);toast(`Prévia como ${currentPerson().role}: ${currentPerson().name}.`);}});return;
    }
    if(account&&(['new-action','new-person'].includes(action)||action.startsWith('verify-action:')||action.startsWith('start-routine:'))){toast('Esta operação ainda é feita pelo app ou depende de um fluxo administrativo da organização.');return;}
    if(action.startsWith('action-transition:')){openCorrectiveAction(action.slice('action-transition:'.length));return;}
    if(action==='new-action'){openActionForm();return;}
    if(action.startsWith('verify-action:')){const id=action.slice(14);const item=data.actions.find(i=>i.id===id);if(item)openActionForm(item);return;}
    if(action==='new-appointment'&&account){openAccountAppointment();return;}
    if(action==='new-appointment'){
      const appointmentTypeField=account?selectChoiceField('Tipo de compromisso','type',[{value:'VISITA_TECNICA',label:'Visita técnica'},{value:'REINSPECAO',label:'Reinspeção'},{value:'TREINAMENTO',label:'Treinamento'},{value:'IMPLANTACAO',label:'Implantação'}]):selectField('Tipo','type',['Visita','Rotina','Retorno','Revisão']);
      const draft=creationDraft();openForm({title:'Adicionar compromisso',kicker:'Agenda',submit:'Adicionar à agenda',fields:`${field('Nome do compromisso','title','text','Visita de acompanhamento')}<div class="grid-two">${selectField('Unidade','unit',unitNames('agenda'))}${selectField('Responsável','person',scopedPeople().map(p=>p.name))}</div><div class="grid-two">${field('Data','date','date',isoToday,true,'',isoToday)}${field('Horário','time','time','09:00',true,'','09:00')}</div>${appointmentTypeField}`,onSubmit:async f=>{const title=f.get('title').trim();if(title.length<3)throw new Error('Informe um nome de pelo menos 3 caracteres.');if(account){const unit=unitRecord(f.get('unit')),person=personRecord(f.get('person')),id=draft.id;await saveAccountChange({entity:'compromisso',recordId:id,body:{id,unidadeId:unit.id,profissionalId:person.id,quando:`${f.get('date')}T${f.get('time')}:00`,duracaoEmMinutos:90,tipo:f.get('type'),situacao:'AGENDADA',observacao:title},success:'Compromisso salvo na agenda e registrado na trilha.'});return;}data.appointments.push({id:uuid(),date:f.get('date'),time:f.get('time'),title,unit:f.get('unit'),person:f.get('person'),type:f.get('type')});persist();render();toast('Compromisso adicionado à agenda desta prévia.');}});return;
    }
    if(action.startsWith('edit-appointment:')&&account){openAccountAppointment(action.slice('edit-appointment:'.length));return;}
    if(action.startsWith('edit-appointment:')){const item=data.appointments.find(a=>a.id===action.slice(17));if(item)toast(`${item.title} · ${item.unit} · ${formatDate(item.date)} às ${item.time}.`);return;}
    if(action.startsWith('edit-unit:')&&account){openAccountUnit(action.slice(10));return;}
    if(action==='new-unit'){
      if(account){openAccountUnit();return;}
      openForm({title:'Adicionar unidade à carteira',kicker:'Unidades',submit:'Adicionar unidade',fields:`${field('Nome da unidade','name','text','Ex.: Unidade Central')}<div class="grid-two">${field('Município','city','text','Cidade · UF')}${selectField('Situação inicial','status',['Em dia','Em revisão'])}</div>`,hint:'Unidades criadas nesta prévia não formam uma organização real.',onSubmit:async f=>{const name=f.get('name').trim();if(name.length<3)throw new Error('O nome da unidade precisa ter pelo menos 3 caracteres.');if(data.units.some(u=>u.name.toLowerCase()===name.toLowerCase()))throw new Error('Esta unidade já existe na prévia.');data.units.push({id:initials(name),name,city:f.get('city')||'Município não informado',status:f.get('status'),score:100,last:'Sem registros',routines:'0 / 0',issues:0});persist();render();toast('Unidade adicionada à prévia.');}});return;
    }
    if(action.startsWith('member-access:')){openMemberAccess(action.slice(14));return;}
    if(action.startsWith('temperature-action:')){openTemperatureAction(action.slice(19));return;}
    if(action.startsWith('temperature-approve:')){decideTemperatureAction(action.slice(20),'APROVADA');return;}
    if(action.startsWith('temperature-return:')){decideTemperatureAction(action.slice(19),'DEVOLVIDA');return;}
    if(action==='new-equipment'){openEquipmentEditor();return;}
    if(action.startsWith('edit-equipment:')){openEquipmentEditor(action.slice(15));return;}
    if(action==='new-temperature'){
      const accountEquipment=inScope(data.equipment).filter(item=>item.id&&item.active&&Number.isFinite(item.minimum)&&Number.isFinite(item.maximum));
      const equipmentField=account?selectRecordsField('Equipamento','equipment',accountEquipment,{text:item=>`${item.name} · ${item.minimum} a ${item.maximum} °C · ${item.unit}`}):selectField('Equipamento','equipment',['Câmara fria 01','Geladeira de preparo','Balcão refrigerado','Câmara fria 02']);
      const locationFields=account?'':`${selectField('Unidade','unit',unitNames('fichas'))}${selectField('Responsável','person',scopedPeople().map(p=>p.name))}`;
      const draft=creationDraft();openForm({title:'Registrar medição',kicker:'Temperaturas',submit:account?'Salvar medição':'Salvar medição local',fields:`${equipmentField}${locationFields}${field('Temperatura (°C)','value','number','3,2',true,'step="0.1" min="-40" max="120"')}${account?selectChoiceField('Turno','turno',[{value:'MANHA',label:'Manhã'},{value:'TARDE',label:'Tarde'},{value:'NOITE',label:'Noite'}]):''}`,hint:account?'O resultado será avaliado com os limites cadastrados para o equipamento selecionado.':'A faixa de 0 a 5 °C é apenas o parâmetro de leitura desta prévia, não uma definição normativa.',onSubmit:async f=>{const value=Number(f.get('value'));if(!Number.isFinite(value)||value < -40||value>120)throw new Error('Informe uma temperatura entre −40 e 120 °C.');if(account){const equipment=accountEquipment.find(item=>item.id===f.get('equipment'));if(!equipment)throw new Error('Selecione um equipamento com faixa configurada.');const within=value>=equipment.minimum&&value<=equipment.maximum,id=draft.id,em=draft.now();await saveAccountChange({entity:'medicao',recordId:id,body:{id,unidadeId:equipment.unitId,equipamentoId:equipment.id,nomeDoEquipamento:equipment.name,minimo:equipment.minimum,maximo:equipment.maximum,leitura:value,turno:f.get('turno'),emMillis:em,dentroDaFaixa:within,autorId:account.id,autorNome:account.name},success:within?'Medição salva e dentro da faixa cadastrada.':'Medição salva; confira o equipamento e registre o acompanhamento no app.'});return;}const out=value<0||value>5;const record={time:new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit'}).format(new Date()),equipment:f.get('equipment'),unit:f.get('unit'),value,person:f.get('person'),status:out?'Acompanhar':'Dentro da faixa'};data.temperatures.unshift(record);if(out){data.actions.unshift({id:uuid(),title:`Verificar medição de ${record.equipment} (${value.toLocaleString('pt-BR')} °C)`,unit:record.unit,person:record.person,due:isoToday,status:'Pendente',source:'Temperatura'});}persist();render();toast(out?'Medição registrada e ação de acompanhamento criada na prévia.':'Medição registrada nesta prévia.');}});return;
    }
    if(action==='new-lot'){
      const accountProducts=inScope(data.products).filter(item=>item._recordId&&item._unitId);
      const productField=account?selectRecordsField('Produto','product',accountProducts,{value:item=>item._recordId,text:item=>`${item.name} · ${item.unit||'Unidade'}`}):selectField('Produto','product',data.products.map(item=>item.name));
      const accountFields=`${selectChoiceField('Conservação','conservacao',[{value:'RESFRIADO',label:'Resfriado'},{value:'CONGELADO',label:'Congelado'},{value:'AMBIENTE',label:'Ambiente'}])}${field('Quantidade total do lote','quantity','number','1',true,'min="0.001" step="0.001"','1')}`;
      const measureField=selectChoiceField('Medida do lote','measure',[{value:'un.',label:'Unidades'},{value:'porções',label:'Porções'},{value:'g',label:'Gramas'},{value:'kg',label:'Quilos'},{value:'ml',label:'Mililitros'},{value:'L',label:'Litros'}]);
      let preparedDefault=isoToday,expiryDefault=plusDays(today,3);
      if(account){
        const zone=data.units.find(unit=>unit.id===accountProducts[0]?._unitId)?.timeZone||'America/Sao_Paulo';
        const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
        preparedDefault=`${parts.year}-${parts.month}-${parts.day}`;
        const expiry=new Date(`${preparedDefault}T12:00:00.000Z`);expiry.setUTCDate(expiry.getUTCDate()+3);expiryDefault=expiry.toISOString().slice(0,10);
      }
      const demoFields=`${selectField('Unidade','unit',unitNames('fichas'))}${selectField('Responsável','person',scopedPeople().map(person=>person.name))}`;
      const draft=creationDraft();openForm({title:'Registrar lote de produção',kicker:'Lotes e validades',submit:account?'Salvar lote':'Salvar e atualizar prévia',fields:`${productField}${account?accountFields+measureField:demoFields}<div class="grid-two">${field('Data de preparo','prepared','date',preparedDefault,true,'',preparedDefault)}${field('Validade','expires','date',expiryDefault,true,'',expiryDefault)}</div>`,hint:account?'Datas informadas manualmente; a origem da regra de validade fica indisponível neste registro. Confira as datas e o processo com o responsável antes de salvar.':'Confirme as regras de validade antes de usar no processo. O código é ilustrativo nesta prévia.',onSubmit:async f=>{const prepared=f.get('prepared'),expires=f.get('expires');if(expires<prepared)throw new Error('A validade não pode ser anterior à data de preparo.');if(account){const product=accountProducts.find(item=>item._recordId===f.get('product'));if(!product)throw new Error('Selecione um produto sincronizado.');const id=draft.id,unit=scopedUnits().find(item=>item.id===product._unitId);if(!unit)throw new Error('A unidade do produto não está disponível nesta sessão.');const quantity=Number(f.get('quantity'));if(!Number.isFinite(quantity)||quantity<=0)throw new Error('Informe uma quantidade positiva para o lote.');const reserved=await draft.lotCode({accountId:account.id,unidadeId:unit.id,data:prepared}),code=reserved.codigo;await saveAccountChange({entity:'lote',recordId:id,body:{id,unidadeId:unit.id,produtoId:product._recordId,nomeDoProduto:product.name,codigo:code,reservaId:reserved.reservaId,manipuladoEmIso:prepared,venceEmIso:expires,conservacao:f.get('conservacao'),regra:{},regraSugerida:false,quantidade:quantity,unidadeDeMedida:({'un.':'UNIDADE','porções':'UNIDADE','g':'GRAMA','kg':'QUILO','ml':'MILILITRO','L':'LITRO'})[f.get('measure')],autorId:account.id,autorNome:account.name,criadoEmMillis:draft.now(),etiquetasImpressas:0},success:'Lote salvo e vinculado à unidade. Confira as regras de validade da operação.'});return;}const item={id:`L-${prepared.slice(8,10)}${prepared.slice(5,7)}-${String(data.lots.length+2).padStart(2,'0')}`,product:f.get('product'),unit:f.get('unit'),prepared,expires,person:f.get('person')};data.lots.unshift({id:item.id,product:item.product,unit:item.unit,prepared,expires,owner:item.person,status:expires<isoToday?'Vencido':expires===isoToday?'Vence hoje':expires===plusDays(today,1)?'Vence em 1 dia':'No prazo'});persist();render();toast('Lote registrado nesta prévia.');}});return;
    }
    if(action.startsWith('thaw-lot:')){
      const lot=lotByKey(action.slice('thaw-lot:'.length));
      if(!podeDescongelar(lot)){toast('Este lote não pode ser descongelado.');return;}
      const regra=regraDeDescongelamento(lot),fuso=lot.timeZone||'America/Sao_Paulo',prazo=regra.unidade==='HORAS'?`${regra.quantidade} h`:regra.quantidade===1?'1 dia':`${regra.quantidade} dias`;
      const previsto=somarPrazo(agoraNaUnidade(fuso),regra),draft=creationDraft();
      openForm({title:'Iniciar descongelamento',kicker:`Lote ${lot.id}`,submit:'Iniciar descongelamento',
        fields:`<div class="callout"><b>${escapeHtml(lot.product)}</b> · ${escapeHtml(lot.unit)} · congelado em ${formatDate(lot.prepared)}</div>${field('Quantidade a descongelar','quantity','number','',true,'min="0.001" step="any"',lot._quantidade==null?'':String(lot._quantidade))}<p class="field-hint" data-thaw-deadline>Consumir até ${escapeHtml(dataHoraBr(previsto))} (${escapeHtml(prazo)} em 0 a 5 °C, ${regra.sugerida?'sugestão de implantação: o produto não tem regra de descongelamento':'pela regra do produto'}).</p>`,
        hint:'Sai um lote novo, em descongelamento, com etiqueta própria: início, consumir até e "não recongelar". Descongelar o lote inteiro encerra o lote congelado.',
        onSubmit:async f=>{
          const qtd=Number(String(f.get('quantity')||'').replace(',','.')),total=Number(lot._quantidade);
          if(!Number.isFinite(qtd)||qtd<=0)throw new Error('Informe uma quantidade positiva para descongelar.');
          if(Number.isFinite(total)&&total>0&&qtd>total)throw new Error('A quantidade passa do que o lote congelado tem.');
          const inicio=agoraNaUnidade(fuso),vence=somarPrazo(inicio,regra),em=draft.now(),id=draft.id;
          const reservado=await draft.lotCode({accountId:account.id,unidadeId:lot._unitId,data:inicio.slice(0,10)});
          await saveAccountChange({entity:'lote',recordId:id,body:{id,unidadeId:lot._unitId,produtoId:lot._produtoId,nomeDoProduto:lot.product,codigo:reservado.codigo,reservaId:reservado.reservaId,
            manipuladoEmIso:inicio,venceEmIso:vence,conservacao:'DESCONGELAMENTO',regra:{quantidade:regra.quantidade,unidade:regra.unidade,base:'MANIPULACAO',venceNoFimDoDia:false},regraSugerida:regra.sugerida,
            quantidade:qtd,unidadeDeMedida:lot._unidadeDeMedida||'UNIDADE',autorId:account.id,autorNome:account.name,criadoEmMillis:em,etiquetasImpressas:0,
            loteDeOrigemId:lot._recordId,congeladoEmIso:lot._manipuladoEmIso||lot.prepared},
            success:`Descongelamento iniciado no lote ${reservado.codigo}, consumir até ${dataHoraBr(vence)}. Imprima a etiqueta do lote novo.`});
          // No congelado fica o movimento; descongelado por inteiro, ele se encerra como consumo.
          const movimento=randomUuid(),mudanca=randomUuid();
          const gravado=await api.saveChange({id:mudanca,entidade:'movimento_de_lote',registroId:movimento,tipo:'criacao',criadaEmMillis:em,versaoBase:0,corpo:JSON.stringify({id:movimento,loteId:lot._recordId,unidadeId:lot._unitId,
            tipo:'DESCONGELAMENTO_INICIADO',detalhe:`Descongelamento iniciado · ${String(qtd).replace('.',',')} · lote ${reservado.codigo}`,temperatura:null,autorId:account.id,autorNome:account.name,emMillis:em,latitude:null,longitude:null})});
          if(!(Array.isArray(gravado?.aceitos)&&gravado.aceitos.includes(mudanca)))throw new Error('O lote em descongelamento foi criado, mas o movimento no lote congelado não foi aceito. Tente de novo.');
          if(Number.isFinite(total)&&total>0&&qtd>=total){
            const atual=lotByKey(lotKey(lot))||lot;
            await saveAccountChange({entity:'lote',recordId:lot._recordId,type:'atualizacao',version:atual._version,body:{unidadeId:lot._unitId,baixaMotivo:'CONSUMO',baixaQuantidade:total,baixaObservacao:`Descongelado por inteiro no lote ${reservado.codigo}.`,baixaEmMillis:em,autorId:account.id,autorNome:account.name},
              success:`Descongelamento iniciado no lote ${reservado.codigo}, consumir até ${dataHoraBr(vence)}. O lote congelado foi encerrado.`});
          }
        }});
      return;
    }
    if(action==='new-disposal'||action.startsWith('dispose-lot:')){
      const lotId=action.startsWith('dispose-lot:')?action.slice(12):'';const lot=inScope(data.lots).find(l=>lotKey(l)===lotId)||inScope(data.lots).find(l=>l.status==='Vencido')||inScope(data.lots).find(l=>l.status!=='Baixado');
      if(!lot){toast('Nenhum lote ativo disponível para baixa.');return;}
      const accountReasons=[{value:'DESCARTE_VENCIMENTO',label:'Descarte por vencimento'},{value:'DESCARTE_AVARIA',label:'Descarte preventivo ou avaria'},{value:'DESCARTE_TEMPERATURA',label:'Descarte por desvio de temperatura'},{value:'DEVOLUCAO',label:'Devolução ao fornecedor'},{value:'CONSUMO',label:'Consumo'},{value:'TRANSFERENCIA',label:'Transferência para outra unidade'}];
      openForm({title:'Registrar baixa de lote',kicker:`Lote ${lot.id}`,submit:'Registrar motivo',fields:`<div class="callout"><b>${escapeHtml(lot.product)}</b> · ${escapeHtml(lot.unit)} · validade ${formatDate(lot.expires)}</div>${account?selectChoiceField('Motivo','reason',accountReasons):selectField('Motivo','reason',['Validade vencida','Descarte preventivo','Contaminação ou dano','Outro motivo'])}<label class="field-label">Observação<textarea name="notes" placeholder="Registre o destino e o que foi observado." required></textarea></label>${account?'':selectField('Responsável','person',scopedPeople().map(person=>person.name))}`,hint:'A baixa encerra este lote. Confira o produto e o motivo antes de registrar.',onSubmit:async f=>{if(account){const id=lot._recordId;if(!id||!lot._unitId)throw new Error('O lote não tem os identificadores necessários para registrar a baixa.');await saveAccountChange({entity:'lote',recordId:id,type:'atualizacao',version:lot._version,body:{unidadeId:lot._unitId,baixaMotivo:f.get('reason'),baixaQuantidade:Number(lot._quantidade)||1,baixaObservacao:f.get('notes').trim(),baixaEmMillis:Date.now(),autorId:account.id,autorNome:account.name},success:'Baixa salva no lote e registrada na trilha.'});return;}const item={lot:lot.id,product:lot.product,unit:lot.unit,reason:f.get('reason'),notes:f.get('notes').trim(),person:f.get('person'),date:isoToday};data.disposals.unshift(item);data.lots=data.lots.map(l=>l.id===lot.id?{...l,status:'Baixado'}:l);persist();render();toast('Baixa registrada nesta prévia.');}});return;
    }
    if(action==='new-checkin'){
      // Só modelos vigentes (publicados e não substituídos); o do sistema vem primeiro.
      const vigentes=account?visitTemplates().filter(item=>item.vigente):[];
      if(account&&!vigentes.length){toast('Nenhum modelo de visita publicado. Publique um modelo em Documentos › Checklists.');return;}
      const templateChoices=vigentes.map(item=>({value:item.id,label:`${item.corpo.nome} · v. ${item.corpo.versao||1}`}));
      const draft=creationDraft();openForm({title:'Registrar início de check-in',kicker:'Rotinas e visitas',submit:'Iniciar check-in',fields:`${account?selectChoiceField('Modelo de visita','routine',templateChoices,templateChoices[0].value):selectField('Rotina','routine',['Checklist de abertura','Recebimento de alimentos','Boas práticas de manipulação'])}${selectField('Unidade','unit',unitNames('visitas'))}${account?'':`${selectField('Responsável','person',scopedPeople().map(p=>p.name))}${field('Horário','time','time','09:00')}`}`,hint:account?'O check-in abre uma visita e permite preencher o roteiro no portal ou no Android. Evidências e encerramento seguem no Android.':'Na versão Android, os registros de campo ficam disponíveis sem conexão.',onSubmit:async f=>{if(account){const unit=unitRecord(f.get('unit')),id=draft.id,em=draft.now(),template=vigentes.find(item=>item.id===f.get('routine'));if(!template)throw new Error('Escolha um modelo de visita publicado.');await saveAccountChange({entity:'visita',recordId:id,body:{id,unidadeId:unit.id,roteiroId:template.id,roteiroVersao:template.corpo.versao||1,nomeDoRoteiro:template.corpo.nome,donoId:account.id,iniciadaEmMillis:em,encerradaEmMillis:null,situacao:'EM_ANDAMENTO',score:null},success:'Check-in aberto. Você já pode preencher as respostas no portal ou no Android.'});return;}data.routines.unshift({time:f.get('time'),name:f.get('routine'),unit:f.get('unit'),person:f.get('person'),done:0,total:f.get('routine').includes('Boas práticas')?48:6,status:'Em andamento'});persist();render();toast('Check-in iniciado nesta prévia.');}});return;
    }
    if(action==='new-issue'){
      const visitOptions=inScope(data.routines).filter(item=>item._recordId&&item._unitId);
      const linkVisit=account?selectRecordsField('Visita relacionada','visit',visitOptions,{value:item=>item._recordId,text:item=>`${item.unit} · ${formatDate(item._date)} · ${item.name}`}):'';
      const draft=creationDraft();openForm({title:'Registrar não conformidade',kicker:'Qualidade',submit:'Registrar ocorrência',fields:`${field('Descrição do achado','title','text','Descreva o que foi observado')}${linkVisit}<div class="grid-two">${account?'':selectField('Unidade','unit',unitNames('fichas'))}${selectField('Seção','section',['Recebimento','Armazenamento','Higienização','Temperaturas','Equipe'])}</div><div class="grid-two">${selectField('Severidade','severity',['Alta','Média','Baixa'])}${selectField('Responsável','person',scopedPeople().map(p=>p.name))}</div>${account?field('Prazo para correção','due','date',plusDays(today,7),true,'',plusDays(today,7)):''}`,hint:account?'A ocorrência ficará vinculada à visita selecionada. Defina a ação corretiva e acompanhe a eficácia na área Plano de ação. Fotos e outras evidências continuam disponíveis no app.':'',onSubmit:async f=>{const title=f.get('title').trim();if(title.length<5)throw new Error('Descreva o achado com ao menos 5 caracteres.');if(account){const visit=visitOptions.find(item=>item._recordId===f.get('visit'));if(!visit)throw new Error('Selecione uma visita sincronizada.');const id=draft.id,person=personRecord(f.get('person')),severity={Alta:'ALTA',Média:'MEDIA',Baixa:'BAIXA'}[f.get('severity')];await saveAccountChange({entity:'nao_conformidade',recordId:id,body:{id,unidadeId:visit._unitId,visitaId:visit._recordId,descricao:title,gravidade:severity,prazoIso:f.get('due'),responsavel:person.name,secao:f.get('section'),anexos:[],abertaEmMillis:draft.now(),autorId:account.id,autorNome:account.name},success:'Ocorrência registrada e vinculada à visita.'});return;}const item={id:String(data.issues.length+43).padStart(3,'0'),title,unit:f.get('unit'),section:f.get('section'),person:f.get('person'),date:isoToday,status:'Pendente',severity:f.get('severity')};data.issues.unshift(item);data.actions.unshift({id:`A-${item.id}`,title:`Definir ação: ${title}`,unit:item.unit,person:item.person,due:isoToday,status:'Pendente',source:`NC #${item.id}`});persist();render();toast('Ocorrência e ação pendente adicionadas à prévia.');}});return;
    }
    if(action.startsWith('lot-category:')){categoriaDosLotes=action.slice(13)||'todas';render('lots');return;}
    if(action==='clear-lot-selection'){lotesMarcados.clear();render('lots');return;}
    if(action==='reprint-lots'){comModulos(['qr','etiquetas'],()=>reimprimirEmLote());return;}
    if(action.startsWith('product-category:')){categoriaDosProdutos=action.slice(17)||'todas';render('products');return;}
    if(action==='new-product'){formularioDeProduto(null);return;}
    if(action.startsWith('edit-product:')){const produto=(data.products||[]).find(item=>item._recordId===action.slice(13));if(produto)formularioDeProduto(produto);return;}
    if(action==='new-ficha'||action.startsWith('revise-ficha:')){
      const source=action.startsWith('revise-ficha:')?data.fichas.find(item=>item.id===action.slice(13)):null;
      if(action.startsWith('revise-ficha:')&&(!source?.recipe||!canWriteAccountAction(action))){toast('Esta ficha não está disponível para revisão.');return;}
      const previous=source?.recipe;
      const measureChoices=[{value:'GRAMA',label:'Grama (g)'},{value:'QUILO',label:'Quilo (kg)'},{value:'MILILITRO',label:'Mililitro (ml)'},{value:'LITRO',label:'Litro (L)'},{value:'UNIDADE',label:'Unidade'}];
      const storageChoices=[{value:'RESFRIADO',label:'Resfriado'},{value:'CONGELADO',label:'Congelado'},{value:'AMBIENTE',label:'Temperatura ambiente'},{value:'DESCONGELAMENTO',label:'Descongelamento'}];
      const initialUnit=source?.unit||unitNames('fichas')[0];
      const optionsForUnit=unit=>inScope(data.insumos).filter(item=>item.unit===unit&&!item.archived).map(item=>{const id=item._recordId||item.id||item.name;return `<option value="${escapeHtml(id)}">${escapeHtml(item.name)} · ${escapeHtml(String(item.purchaseUnit||''))}</option>`;}).join('');
      const rowMarkup=(index,unit)=>`<div class="recipe-editor-row" data-recipe-row="${index}"><label class="field-label"><span>Insumo</span><select name="recipeInsumo${index}" ${index===0?'required':''}><option value="">Selecione o insumo</option>${optionsForUnit(unit)}</select></label><div class="grid-two">${field('Quantidade bruta',`recipeQuantity${index}`,'number','Ex.: 500',index===0,'min="0.000001" step="any"')}${selectChoiceField('Unidade',`recipeMeasure${index}`,measureChoices)}</div><div class="grid-two">${field('Fator de correção',`recipeFactor${index}`,'number','1',index===0,'min="1" step="any"','1')}${field('Observação',`recipeNote${index}`,'text','Opcional',false)}</div><button type="button" class="inline-link recipe-remove" data-remove-recipe="${index}">Remover ingrediente</button></div>`;
      const productOptions=unit=>inScope(data.products).filter(item=>item.unit===unit&&item._recordId).map(item=>`<option value="${escapeHtml(item._recordId)}">${escapeHtml(item.name)}</option>`).join('');
      const fields=`${field('Nome da ficha','name','text','Ex.: Sopa de legumes') }<div class="grid-two">${selectField('Unidade','unit',unitNames('fichas'))}${field('Tipo de preparação','category','text','Ex.: Acompanhamento',false)}</div><label class="field-label"><span>Produto relacionado (opcional)</span><select name="product"><option value="">Sem produto vinculado</option>${productOptions(initialUnit)}</select></label><div class="grid-two">${field('Número de porções','portions','number','1',true,'min="1" step="1"','1')}${field('Rendimento final','yield','number','1000',true,'min="0.000001" step="any"')}</div><div class="grid-two">${selectChoiceField('Unidade do rendimento','yieldUnit',measureChoices)}${field('Tempo de preparo (min)','prepMinutes','number','Opcional',false,'min="0" step="1"')}</div><div class="grid-two">${selectChoiceField('Conservação','storage',storageChoices)}${field('Validade após preparo (dias)','shelfDays','number','Opcional',false,'min="1" step="1"')}</div><label class="field-label"><span>Modo de preparo · um passo por linha; use [CRÍTICO] nos pontos críticos</span><textarea name="instructions" placeholder="1. Higienize os ingredientes&#10;2. Cozinhe até atingir o ponto"></textarea></label><label class="field-label"><span>Utensílios · separados por vírgula</span><textarea name="utensils"></textarea></label><div class="recipe-editor" data-recipe-rows>${rowMarkup(0,initialUnit)}</div><button class="button button-secondary button-small" type="button" data-add-recipe>Adicionar ingrediente</button>`;
      const draft=creationDraft();openForm({title:source?'Criar nova versão da ficha':'Criar ficha técnica',kicker:'Produção · receita',submit:account?'Salvar e sincronizar':'Adicionar à prévia',fields,hint:'Use a quantidade bruta consumida na produção. O custo e a composição são recalculados a partir dos insumos da unidade.',onSubmit:async f=>{
        const name=f.get('name').trim();if(name.length<3||name.length>160)throw new Error('O nome da ficha precisa ter entre 3 e 160 caracteres.');
        const numeric=(key,label,{optional=false,minimum=0,maximum=1000000000,integer=false}={})=>{const raw=String(f.get(key)||'').trim();if(optional&&!raw)return null;const value=Number(raw.replace(',','.'));if(!Number.isFinite(value)||value<minimum||value>maximum||(integer&&!Number.isInteger(value)))throw new Error(`${label} precisa ser válido e estar entre ${minimum} e ${maximum}.`);return value;};
        const portions=numeric('portions','Número de porções',{minimum:1,integer:true}),yieldValue=numeric('yield','Rendimento',{minimum:Number.MIN_VALUE});
        const prepMinutes=numeric('prepMinutes','Tempo de preparo',{optional:true,integer:true}),shelfDays=numeric('shelfDays','Validade',{optional:true,minimum:1,integer:true});
        const unitNameValue=source?.unit||f.get('unit'),entries=[];
        for(const row of dialog.querySelectorAll('[data-recipe-row]')){
          const index=row.dataset.recipeRow,insumoKey=f.get(`recipeInsumo${index}`),quantityText=String(f.get(`recipeQuantity${index}`)||'').trim();
          if(!insumoKey&&!quantityText)continue;
          if(!insumoKey||!quantityText)throw new Error('Escolha um insumo e informe sua quantidade em cada linha preenchida.');
          const insumo=data.insumos.find(item=>(item._recordId||item.id||item.name)===insumoKey&&item.unit===unitNameValue);
          if(!insumo)throw new Error('Um dos insumos não está disponível na unidade selecionada.');
          const quantity=numeric(`recipeQuantity${index}`,`Quantidade de ${insumo.name}`,{minimum:Number.MIN_VALUE});
          const factor=numeric(`recipeFactor${index}`,`Fator de correção de ${insumo.name}`,{minimum:1});
          entries.push({insumoId:insumo._recordId||insumo.id||insumo.name,nome:insumo.name,quantidade:quantity,unidade:f.get(`recipeMeasure${index}`),fatorDeCorrecao:factor,observacao:String(f.get(`recipeNote${index}`)||'').trim()||null});
        }
        if(!entries.length||entries.length>200)throw new Error('Adicione de 1 a 200 ingredientes à ficha.');
        const instructions=String(f.get('instructions')||'').split(/\r?\n/).map(value=>value.trim()).filter(Boolean).map((text,index)=>({ordem:index+1,descricao:text.replace(/^\[CRÍTICO\]\s*/i,''),pontoCritico:/^\[CRÍTICO\]/i.test(text)}));
        if(instructions.length>50||instructions.some(step=>!step.descricao||step.descricao.length>2000))throw new Error('Informe até 50 passos, com descrição de até 2.000 caracteres.');
        const body={id:account?draft.id:`demo-${randomUuid()}`,unidadeId:account?unitRecord(unitNameValue).id:unitNameValue,nome:name,produtoId:String(f.get('product')||'')||null,tipo:String(f.get('category')||'').trim()||null,versao:previous?Number(previous.versao)+1:1,substituiVersao:source?.id||null,porcoes:portions,rendimento:{valor:yieldValue,unidade:f.get('yieldUnit')},tempoDePreparoEmMinutos:prepMinutes===null?null:Math.round(prepMinutes),conservacao:f.get('storage'),validadeEmDias:shelfDays===null?null:Math.round(shelfDays),ingredientes:entries,modoDePreparo:instructions,utensilios:String(f.get('utensils')||'').split(/[,;\n]/).map(value=>value.trim()).filter(Boolean)};
        if(account){await saveAccountChange({entity:'ficha_tecnica',recordId:body.id,body,success:'Ficha técnica salva e sincronizada com o aplicativo Android.'});return;}
        const selectedUnit=unitNameValue;data.fichas.unshift({id:body.id,name,category:body.tipo||'Preparação',unit:selectedUnit,portionCount:portions,yield:`${yieldValue} ${body.rendimento.unidade}`,recipeStatus:'Prévia local',ingredients:entries.map(item=>({name:item.nome,quantity:item.quantidade,measure:item.unidade,resolved:true}))});persist();render();toast('Ficha técnica adicionada à prévia.');
      }});
      const form=dialog.querySelector('form'),rows=form.querySelector('[data-recipe-rows]'),unitSelect=form.elements.unit,productSelect=form.elements.product,addButton=form.querySelector('[data-add-recipe]');
      let nextRow=1;
      if(previous){
        const values={name:previous.nome,unit:source.unit,category:previous.tipo,product:previous.produtoId,
          portions:previous.porcoes,yield:previous.rendimento?.valor??previous.rendimentoValor,
          yieldUnit:previous.rendimento?.unidade??previous.rendimentoUnidade,prepMinutes:previous.tempoDePreparoEmMinutos,
          storage:previous.conservacao,shelfDays:previous.validadeEmDias,
          instructions:(previous.modoDePreparo||[]).slice().sort((a,b)=>a.ordem-b.ordem).map(step=>`${step.pontoCritico?'[CRÍTICO] ':''}${step.descricao}`).join('\n'),
          utensils:(previous.utensilios||[]).join(', ')};
        for(const [key,value] of Object.entries(values))form.elements.namedItem(key).value=value??'';
        unitSelect.disabled=true;
        const ingredients=previous.ingredientes||[];
        rows.innerHTML=ingredients.map((_,index)=>rowMarkup(index,source.unit)).join('');
        ingredients.forEach((item,index)=>{
          for(const [prefix,value] of Object.entries({recipeInsumo:item.insumoId,recipeQuantity:item.quantidade,
            recipeMeasure:item.unidade,recipeFactor:item.fatorDeCorrecao??1,recipeNote:item.observacao})){
            form.elements.namedItem(`${prefix}${index}`).value=value??'';
          }
        });
        nextRow=ingredients.length;
      }
      addButton.addEventListener('click',()=>{rows.insertAdjacentHTML('beforeend',rowMarkup(nextRow++,unitSelect.value));});
      rows.addEventListener('click',event=>{const button=event.target.closest('[data-remove-recipe]');if(button)button.closest('[data-recipe-row]').remove();});
      unitSelect.addEventListener('change',()=>{for(const select of rows.querySelectorAll('select[name^="recipeInsumo"]')){const selected=select.value;select.innerHTML=`<option value="">Selecione o insumo</option>${optionsForUnit(unitSelect.value)}`;if([...select.options].some(option=>option.value===selected))select.value=selected;}productSelect.innerHTML=`<option value="">Sem produto vinculado</option>${productOptions(unitSelect.value)}`;});
      return;
    }
    if(action==='new-insumo'){
      const measureChoices=[{value:'GRAMA',label:'Grama (g)'},{value:'QUILO',label:'Quilo (kg)'},{value:'MILILITRO',label:'Mililitro (ml)'},{value:'LITRO',label:'Litro (L)'},{value:'UNIDADE',label:'Unidade'}];
      const origins=[{value:'TABELA_PUBLICA',label:'Tabela pública'},{value:'ROTULO_DO_FORNECEDOR',label:'Rótulo do fornecedor'},{value:'LAUDO_PROPRIO',label:'Laudo laboratorial próprio'},{value:'ESTIMADA',label:'Estimativa técnica'}];
      const compositionFields=[['Energia (kcal)','kcal'],['Carboidratos (g)','carboidratos'],['Açúcares totais (g)','acucaresTotais'],['Açúcares adicionados (g)','acucaresAdicionados'],['Proteínas (g)','proteinas'],['Gorduras totais (g)','gordurasTotais'],['Gorduras saturadas (g)','gordurasSaturadas'],['Gorduras trans (g)','gordurasTrans'],['Fibras (g)','fibra'],['Sódio (mg)','sodio']];
      const compositionInput=compositionFields.map(([label,name])=>field(label,name,'number','0',true,'min="0" step="any"','0')).join('');
      const fields=`${field('Nome do insumo','name','text','Ex.: Farinha de trigo')}<div class="grid-two">${selectField('Unidade','unit',unitNames('fichas'))}${field('Preço pago (R$)','price','number','0,00',true,'min="0" step="0.01"')}</div><div class="grid-two">${field('Quantidade comprada','purchaseQuantity','number','1',true,'min="0.000001" step="any"','1')}${selectChoiceField('Unidade de compra','purchaseUnit',measureChoices)}</div><div class="grid-two">${field('Densidade (g/ml)','density','number','1',true,'min="0.000001" step="any"','1')}${selectChoiceField('Origem nutricional','source',origins)}</div>${field('Referência da composição','reference','text','Ex.: rótulo do fornecedor',false)}<div class="grid-two">${field('Alergênicos (códigos separados por vírgula)','allergens','text','Ex.: TRIGO, LEITE',false)}${field('Pode conter (códigos separados por vírgula)','mayContain','text','Ex.: SOJA',false)}</div>${selectChoiceField('Contém ingrediente transgênico','transgenic',[{value:'false',label:'Não'},{value:'true',label:'Sim'}])}<details class="nutrition-fields"><summary>Composição por 100 g ou 100 ml</summary><div class="grid-two">${compositionInput}</div></details>`;
      const draft=creationDraft();openForm({title:'Cadastrar insumo',kicker:'Almoxarifado · ficha técnica',submit:account?'Salvar e sincronizar':'Adicionar à prévia',fields,hint:'Informe os valores da composição nutricional conforme a origem selecionada. Códigos aceitos para alergênicos: TRIGO, CENTEIO, CEVADA, AVEIA, TRITICALE, CRUSTACEOS, OVOS, PEIXES, AMENDOIM, SOJA, LEITE, AMENDOA, AVELA, CASTANHA_DE_CAJU, CASTANHA_DO_BRASIL, MACADAMIA, NOZES, PECA, PISTACHE, PINOLI, CASTANHAS e LATEX_NATURAL.',onSubmit:async f=>{
        const name=f.get('name').trim();if(name.length<2||name.length>160)throw new Error('O nome do insumo precisa ter entre 2 e 160 caracteres.');
        const numeric=(key,label,maximum)=>{const value=Number(String(f.get(key)||'').replace(',','.'));if(!Number.isFinite(value)||value<0||value>maximum)throw new Error(`${label} precisa estar entre zero e ${maximum}.`);return value;};
        const price=numeric('price','Preço',9999999999999.99),purchaseQuantity=numeric('purchaseQuantity','Quantidade de compra',1000000000),density=numeric('density','Densidade',1000000);
        if(purchaseQuantity<=0||density<=0)throw new Error('Quantidade de compra e densidade precisam ser maiores que zero.');
        const composition=Object.fromEntries(compositionFields.map(([,key])=>[key,numeric(key,'Composição nutricional',1000000000)]));
        if(composition.acucaresAdicionados>composition.acucaresTotais)throw new Error('Açúcares adicionados não podem superar os açúcares totais.');
        if(composition.gordurasSaturadas+composition.gordurasTrans>composition.gordurasTotais)throw new Error('Gorduras saturadas e trans não podem superar as gorduras totais.');
        const allergenCodes=new Set(['TRIGO','CENTEIO','CEVADA','AVEIA','TRITICALE','CRUSTACEOS','OVOS','PEIXES','AMENDOIM','SOJA','LEITE','AMENDOA','AVELA','CASTANHA_DE_CAJU','CASTANHA_DO_BRASIL','MACADAMIA','NOZES','PECA','PISTACHE','PINOLI','CASTANHAS','LATEX_NATURAL']);
        const tokens=key=>String(f.get(key)||'').split(',').map(value=>value.trim().toUpperCase().replace(/[ -]+/g,'_')).filter(Boolean);
        const allergens=tokens('allergens'),mayContain=tokens('mayContain');
        if([...allergens,...mayContain].some(value=>!allergenCodes.has(value)))throw new Error('Revise os códigos de alergênicos usando a lista do formulário.');
        if(mayContain.some(value=>allergens.includes(value)))throw new Error('Um mesmo alergênico não pode aparecer em “contém” e “pode conter”.');
        const record={name,unit:f.get('unit'),cost:Math.round(price*100)/100,purchaseQuantity,purchaseUnit:f.get('purchaseUnit'),density,allergens,mayContain,source:f.get('source'),reference:f.get('reference').trim(),transgenic:f.get('transgenic')==='true',composition};
        if(account){const unit=unitRecord(record.unit),id=draft.id;await saveAccountChange({entity:'insumo',recordId:id,body:{id,unidadeId:unit.id,nome:name,precoCentavos:Math.round(price*100),precoPorQuantidade:purchaseQuantity,precoPorUnidade:record.purchaseUnit,composicaoPor100:composition,densidade:density,alergenicos:allergens,podeConter:mayContain,origemDaComposicao:record.source,referenciaDaComposicao:record.reference||null,transgenico:record.transgenic},success:'Insumo sincronizado e registrado na trilha da unidade.'});return;}
        data.insumos.unshift(record);persist();render();toast('Insumo adicionado à prévia.');
      }});return;
    }
    if(action==='new-person'){
      openForm({title:'Convidar pessoa',kicker:'Equipe e acessos',submit:'Convidar pessoa',fields:`${field('Nome','name','text','Nome e sobrenome')}<div class="grid-two">${selectField('Perfil','role',['Nutricionista','Equipe da cozinha'])}${selectField('Unidade','unit',unitNames('fichas'))}</div>`,hint:'Na prévia, nenhum convite é enviado e nenhuma conta é criada. Na conta de verdade, a pessoa recebe um link por e-mail e escolhe a própria senha.',onSubmit:async f=>{const name=f.get('name').trim();if(name.length<3)throw new Error('Informe nome e sobrenome.');const role=f.get('role');data.team.push({initials:initials(name),name,role,access:role==='Nutricionista'?'Visitas, temperaturas e ações':'Rotinas, lotes e registros',unit:f.get('unit')});persist();render();toast('Pessoa adicionada somente à prévia. Nenhum convite foi enviado.');}});return;
    }
    if(action.startsWith('start-routine:')){const [,name,unit]=action.split(':');const item=data.routines.find(r=>r.name===name&&r.unit===unit);if(item){item.status='Em andamento';persist();render();toast('Check-in iniciado nesta prévia.');}return;}
    if(action.startsWith('inspect-issue:')){const item=data.issues.find(i=>i.id===action.slice(14));if(item){if(account){toast(`${item.title} · ${item.unit} · ${item.severity} · ${formatDate(item.date)}.`);return;}const linked=data.actions.find(a=>a.source===`NC #${item.id}`);openActionForm(linked||{title:item.title,unit:item.unit,person:item.person,due:isoToday,status:item.status==='Concluída'?'Concluída':'Em andamento',source:`NC #${item.id}`});}return;}
    if(action.startsWith('documents-tab:')){activeModelTab=action.slice(14);render();return;}
    if(action.startsWith('document-detail:')&&account){openDocumentDetail(action.slice('document-detail:'.length));return;}
    if(action.startsWith('document-detail:')){toast(account?'A listagem está sincronizada; o acesso a anexos ainda não está conectado.':`Acervo ilustrativo: ${action.slice(16)}. Arquivos de cliente não estão disponíveis nesta prévia.`);return;}
    if(action.startsWith('product-detail:')){const id=action.slice(15),ficha=data.fichas?.find(item=>item.id===id);if(account&&ficha){document.getElementById(`ficha-${ficha.id}`)?.scrollIntoView({behavior:'smooth',block:'center'});return;}toast(account?'Nenhuma ficha técnica está vinculada a este produto.':`Ficha demonstrativa · ${id}.`);return;}
    if(action.startsWith('team-detail:')){toast(`Permissões de referência para ${action.slice(12)}. Nenhum convite ou dado pessoal foi enviado.`);return;}
    if(action.startsWith('report-pdf:')||action.startsWith('report-print:')){
      const [kind,type]=action.split(':'),meta=REPORT_DOCS.find(item=>item[0]===type);
      if(!meta)return;
      if(!window.BopraRelatorios){comModulos(['relatorios'],()=>handleAction(action));return;}
      // O relatório sai com a identidade da consultoria (Configurações), quando houver.
      // Com a janela de 90 dias, o documento sai do recorte inteiro: histórico do período ou snapshot completo.
      const completo=['temperaturas','lotes','resumo'].includes(type);
      const documento=!completo?Promise.resolve().then(()=>reportDocument(type)):periodoDoHistorico()&&type!=='lotes'?historicoTempCompleto().then(()=>comDadosCompletos(()=>reportDocument(type))):comDadosCompletos(()=>reportDocument(type));
      const comIdentidade=Promise.all([documento,settingsManager.paraRelatorio().catch(()=>({}))]).then(([doc,extra])=>({...doc,...extra}));
      if(kind==='report-print'){comIdentidade.then(doc=>window.BopraRelatorios.imprimir(doc)).catch(failure=>toast(failure?.message||'Não foi possível preparar o documento.','error'));return;}
      const name=`bopra-${type}-${toLocalIso(today)}.pdf`;
      toast('Gerando o PDF…');
      comIdentidade.then(doc=>window.BopraRelatorios.baixarPdf(doc,name)).then(()=>toast(`PDF pronto: ${name}`)).catch(error=>toast(error.message||'Não foi possível gerar o PDF.'));
      return;
    }
    if(action==='export:report'){
      if(account){const report=accountReportData();downloadCsv('bopra-relatorio-filtrado.csv',[[`Período: ${report.range}`],[`De: ${report.from}`],[`Até: ${report.to}`],[`Unidade: ${report.unit==='all'?'Todas':report.unit}`],[`Modelo: ${report.model==='all'?'Todos':report.model}`],[],['Unidade','Visitas','Concluídas','Conformidade média','Itens recorrentes','NCs abertas','Situação'],...report.units.map(unit=>[unit.name,unit.visits,unit.completed,Number.isFinite(unit.score)?`${unit.score}%`:'Sem nota',unit.recurring,unit.openIssues,unit.status])]);}
      else downloadCsv('bopra-resumo-demonstrativo.csv',[['Unidade','Conformidade','NCs abertas','Situação'],...scopedUnits().map(u=>[u.name,Number.isFinite(u.score)?`${u.score}%`:'Sem nota',u.issues,u.status])]);
      return;
    }
    if(action==='export:dossier'){downloadCsv(account?'bopra-resumo-operacional.csv':'bopra-dossie-demonstrativo.csv',[['Seção',account?'Registros disponíveis':'Registros de exemplo'],['Visitas',inScope(data.routines).length],['Ocorrências',inScope(data.issues).length],['Ações',inScope(data.actions).length],['Documentos',inScope(data.documents).length]]);toast(account?'Resumo preparado no navegador.':'Resumo demonstrativo preparado localmente.');return;}
  }
  // Proteção contra fórmula no CSV: só para texto. Número (como a leitura -18.5 de um congelador) sai como está.
  function downloadCsv(filename,rows){const csv=rows.map(row=>row.map(cell=>{let value=String(cell??'');const numeric=(typeof cell==='number'&&Number.isFinite(cell))||/^-?\d+(?:[.,]\d+)?$/.test(value);if(!numeric&&/^[\s]*[=+@-]/.test(value))value=`'${value}`;return `"${value.replace(/"/g,'""')}"`;}).join(';')).join('\r\n');const blob=new Blob([`\uFEFF${csv}`],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);}
  function applyFilters() {
    const get=name=>document.querySelector(`[data-filter="${name}"]`)?.value||'all';
    if(currentView==='reports'&&account){reportFilters.unit=get('report-unit');reportFilters.range=get('report-range');reportFilters.model=get('report-model');render('reports');return;}
    if(currentView==='routines'&&document.querySelector('[data-table="routines"]')){const unit=get('routine-unit'),status=get('routine-status');if(unit!==routineFilters.unit||status!==routineFilters.status){routineFilters.unit=unit;routineFilters.status=status;delete linhasVisiveis.routines;refreshList('routines');}}
    const actionUnit=get('action-unit'),actionStatus=get('action-status');document.querySelectorAll('[data-table="actions"] tbody tr').forEach(row=>{row.hidden=(actionUnit!=='all'&&row.dataset.rowUnit!==actionUnit)||(actionStatus!=='all'&&row.dataset.rowStatus!==actionStatus);});
    const agendaUnit=get('agenda-unit'),agendaType=get('agenda-type');document.querySelectorAll('[data-table="agenda"] tbody tr').forEach((row,index)=>{const item=inScope(appointmentRows())[index];row.hidden=(agendaUnit!=='all'&&item?.unit!==agendaUnit)||(agendaType!=='all'&&item?.type!==agendaType);});
    const reportUnit=get('report-unit');document.querySelectorAll('[data-table="reports"] tbody tr').forEach(row=>row.hidden=reportUnit!=='all'&&row.dataset.reportUnit!==reportUnit);
    const unitQuery=(get('unit-search')==='all'?'':get('unit-search')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();const unitStatus=get('unit-status');let shown=0;
    document.querySelectorAll('[data-unit-card]').forEach(card=>{const match=card.dataset.unitCard.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(unitQuery)&&(unitStatus==='all'||card.dataset.status===unitStatus);card.hidden=!match;if(match)shown++;});
    const empty=document.getElementById('unit-empty');if(empty)empty.hidden=shown>0;
  }
  function showSearchResults(query) {
    const box=document.getElementById('search-results');
    const q=query.trim().toLocaleLowerCase('pt-BR');if(!q){box.hidden=true;return;}
    const matches=[];
    Object.entries(labels).forEach(([key,value])=>{if(isAllowed(key)&&value.toLocaleLowerCase('pt-BR').includes(q))matches.push({label:value,detail:'Área do painel',view:key});});
    scopedUnits().filter(u=>u.name.toLocaleLowerCase('pt-BR').includes(q)).forEach(u=>matches.push({label:u.name,detail:'Unidade',view:'units'}));
    inScope(data.actions).filter(a=>a.title.toLocaleLowerCase('pt-BR').includes(q)||a.id.toLocaleLowerCase().includes(q)).forEach(a=>matches.push({label:a.title,detail:`Ação · ${a.unit}`,view:'actions'}));
    inScope(data.lots).filter(l=>l.product.toLocaleLowerCase('pt-BR').includes(q)||l.id.toLocaleLowerCase().includes(q)).forEach(l=>matches.push({label:l.product,detail:`Lote ${l.id}`,view:'lots'}));
    box.innerHTML=matches.length?matches.slice(0,7).map(m=>`<button type="button" data-search-view="${m.view}">${escapeHtml(m.label)}<small>${escapeHtml(m.detail)}</small></button>`).join(''):'<button type="button" tabindex="-1">Nenhum resultado na prévia</button>';
    box.hidden=false;
  }
  document.body.addEventListener('click',event=>{
    const language=event.target.closest('[data-portal-idioma]')?.dataset.portalIdioma;if(language){void changeLanguage(language);return;}
    const action=event.target.closest('[data-action]')?.dataset.action;if(action){handleAction(action);return;}
    const view=event.target.closest('[data-view]')?.dataset.view;if(view){go(view);return;}
    const searchView=event.target.closest('[data-search-view]')?.dataset.searchView;if(searchView){document.getElementById('global-search').value='';document.getElementById('search-results').hidden=true;go(searchView);return;}
    // No celular o campo fica escondido até a busca abrir: o toque na caixa (a lupa) abre e põe o foco no campo.
    const busca=event.target.closest('.global-search');
    if(busca&&!event.target.closest('input,.search-results')){busca.classList.add('aberta');document.getElementById('global-search').focus();return;}
    if(!busca)document.getElementById('search-results').hidden=true;
  });
  // Passar o mouse ou o foco num item do menu já adianta o módulo da área.
  const adiantarArea=event=>{const view=event.target.closest?.('[data-view]')?.dataset.view;if(view&&MODULOS_DA_AREA[view]&&(account||getSession(SESSION_KEY)==='preview')&&isAllowed(view))carregarArea(view).catch(()=>{});};
  document.body.addEventListener('pointerover',adiantarArea);document.body.addEventListener('focusin',adiantarArea);
  document.body.addEventListener('focusout',event=>{const busca=event.target.closest?.('.global-search');if(busca&&!busca.contains(event.relatedTarget))busca.classList.remove('aberta');});
  document.body.addEventListener('input',event=>{if(event.target.matches('[data-filter]'))applyFilters();if(event.target.id==='global-search'){clearTimeout(searchTimer);searchTimer=setTimeout(()=>showSearchResults(event.target.value),100);}});
  document.body.addEventListener('change',event=>{
    if(event.target.matches('[data-temperature-filter]')){const key=event.target.dataset.temperatureFilter;if(Object.hasOwn(temperatureFilters,key)){temperatureFilters[key]=event.target.value;refreshTemperatureResults();}return;}
    if(event.target.matches('[data-unit-context]')){selectUnitContext(event.target.value);return;}
    if(event.target.matches('[data-filter]'))applyFilters();
    const id=event.target.dataset.actionStatus;if(id){if(account){toast('A edição web desta conta ainda não está habilitada.');render();return;}const item=data.actions.find(a=>a.id===id);if(item){item.status=event.target.value;persist();toast(`Etapa de ${item.id} atualizada nesta prévia.`);render();}}
  });
  window.addEventListener('keydown',event=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();document.getElementById('global-search').focus();}if(event.key==='Escape'&&!dialog.open)closeMenu();});
  window.addEventListener('hashchange',()=>{if(account||getSession(SESSION_KEY)==='preview'){const requested=location.hash.slice(1);if(!isAllowed(requested)){history.replaceState(null,'',`#dashboard`);render('dashboard');}else render(requested);}});
  document.getElementById('portal-login-form').addEventListener('submit',async event=>{
    event.preventDefault();
    if(demoOnly)return;
    const form=event.currentTarget,email=form.elements.email.value.trim(),password=form.elements.senha.value;
    const error=document.getElementById('login-error'),submit=form.querySelector('[type="submit"]');
    error.hidden=true;submit.disabled=true;submit.textContent=textoEntrada('conectando');
    let authenticated=false;
    try{
      if(!email||password.length<8)throw new Error('Informe seu e-mail e uma senha válida.');
      if(!api)throw new Error('O serviço seguro de autenticação não está configurado.');
      const user=await api.signIn(email,password);
      authenticated=true;
      form.elements.senha.value='';
      await requirePasswordChange(user);
      const snapshot=await carregarSnapshotDaConta();
      form.elements.senha.value='';
      await applyAccountLanguage(user);
      enterAccount(user,snapshot);
    }catch(failure){
      if(authenticated)await api.signOut().catch(()=>{});
      form.elements.senha.value='';error.textContent=failure.message||'Não foi possível entrar. Tente novamente.';error.hidden=false;
    }finally{submit.disabled=false;submit.textContent=textoEntrada('entrar');}
  });
  // Idioma do portal (i18n.js): começa com o da tela de entrada; ao trocar,
  // a tela aberta é redesenhada com as datas no idioma novo.
  i18n?.aoMudar(idioma=>{aplicarIdiomaEntrada(idioma==='es'?'es':'pt');refreshToday();if(!portal.hidden)render(currentView);});
  i18n?.iniciar();
  if(demoOnly)enterDemo();
  else if(hasRecoveryLink){login.hidden=false;portal.hidden=true;openPasswordRecovery(true);}
  else if(location.hash==='#recuperar'){history.replaceState(null,'',location.pathname+location.search);login.hidden=false;portal.hidden=true;openPasswordRecovery();}
  else if(demoRequested)enterDemo();
  else if(getSession(SESSION_KEY)==='preview'){login.hidden=true;portal.hidden=false;render(location.hash.slice(1));}
  else restoreAccount();
})();
