# Regras do projeto Bopra

- **Mapear é rodar, não ler.** Sempre que for mapear onde algo aparece ou como algo
  se comporta no site ou no portal (marca, textos, telas, fluxos, links), use o e2e
  com o Jev: um teste em `tests/` que abre as páginas e registra o que encontrou,
  com o Jev conferindo a tela. O `grep` no código serve só para o que não renderiza
  no navegador (apps Android e iOS, manifestos, scripts). A skill `verify-bopra`
  diz como lançar e dirigir.
- Rode a suíte do e2e (`npx e2e run`, Node 24 em `/opt/nvm/versions/node/v24.22.1/bin`)
  antes de dar qualquer mudança no site ou no portal por pronta.
- **O CI não passa de 10 minutos.** Do push ao último job verde, a rodada inteira
  de `.github/workflows/` cabe em 10 minutos, e todo job declara
  `timeout-minutes: 10`. Teste novo que empurre um job para perto do limite vem
  com a solução no mesmo PR: mais fatias no `--shard` do e2e, job em paralelo,
  cache ou um teste mais enxuto. Não suba o limite e não pule testes para caber.
