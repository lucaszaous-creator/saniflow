(() => {
  'use strict';
  const plans = [
    {id:'essencial',nome:'Essencial',precoMensalCentavos:9900,unidades:1,membros:3,diasTeste:14,descricao:'Para começar em uma operação.'},
    {id:'profissional',nome:'Profissional',precoMensalCentavos:24900,unidades:5,membros:15,diasTeste:14,descricao:'Para consultorias e equipes em crescimento.'},
    {id:'rede',nome:'Rede',precoMensalCentavos:59900,unidades:20,membros:50,diasTeste:14,descricao:'Para acompanhar uma carteira de unidades.'}
  ].map(plan => Object.freeze(plan));
  Object.defineProperty(window,'SaniflowPlans',{value:Object.freeze(plans),writable:false,configurable:false});
})();
