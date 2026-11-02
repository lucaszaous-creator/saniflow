// O build estático para avaliação substitui somente este arquivo no destino.
// `site` é o endereço do site público; ferramentas/publicar-site.mjs troca o
// domínio provisório pelo real. O portal (app.DOMINIO) aponta para ele os links
// de termos, contato e guias.
window.BopraDeployment = Object.freeze({ demoOnly: false, site: 'https://bopra.example/' });
