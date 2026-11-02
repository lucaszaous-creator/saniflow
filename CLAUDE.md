# Regras do projeto Bopra

- **Mapear é rodar, não ler.** Sempre que for mapear onde algo aparece ou como algo
  se comporta no site ou no portal (marca, textos, telas, fluxos, links), use o e2e
  com o Jev: um teste em `tests/` que abre as páginas e registra o que encontrou,
  com o Jev conferindo a tela. O `grep` no código serve só para o que não renderiza
  no navegador (apps Android e iOS, manifestos, scripts). A skill `verify-bopra`
  diz como lançar e dirigir.
- Rode a suíte do e2e (`npx e2e run`, Node 24 em `/opt/nvm/versions/node/v24.22.1/bin`)
  antes de dar qualquer mudança no site ou no portal por pronta.
- **A rodada do CI cabe em 8 minutos.** Do push ao último job verde, a rodada
  inteira de `.github/workflows/verificacao.yml` (o único workflow de PR e main)
  cabe em 8 minutos de relógio, e todo job declara `timeout-minutes: 10`. No push
  para a main não rodam o e2e com o Jev nem a instalação completa, que já
  passaram no PR. Teste novo que empurre a rodada para perto do limite vem
  com a solução no mesmo PR: mais fatias no e2e (`ferramentas/fatias-e2e.mjs`),
  job em paralelo, cache ou um teste mais enxuto. Não suba o limite e não pule
  testes para caber.
- **O CI só roda o que a mudança pode afetar.** O GitHub cobra minuto de runner
  (o macOS vale dez do Linux) e armazenamento de artefato. Cada job depende do job
  `mudancas` (um só, no `verificacao.yml`) e roda só quando a sua área mudou
  (`ferramentas/mudancas-ci.sh`); job novo entra lá com a sua área. O filtro fica no `if:` do job, nunca no `paths:`
  do workflow, que deixaria a verificação exigida esperando. Artefato tem
  `retention-days` curto, e relatório sobe só em falha. Workflow só manual
  (`workflow_dispatch`, como `apk-cliente.yml`) não precisa do `mudancas`.
- **Teste de desempenho no CI compara com uma referência medida na mesma máquina**,
  nunca com um tempo absoluto: o runner varia, e limite absoluto reprova máquina
  lenta, não código lento.
- **O padrão visual é o da landing page**, no site, no portal e nos dois apps:
  fundo papel morno, títulos grandes em Bricolage Grotesque, azul forte na ação
  com brilho, âmbar como segunda cor, cartões brancos bem arredondados, selos
  coloridos de estado e um cartão escuro por tela. As regras, as cores e os
  componentes estão em `design-system/README.md`. Cor nova entra primeiro em
  `design-system/tokens.json` (`ferramentas/sincronizar-design.py`), nunca como
  valor solto no código. Nada de rótulo em caixa alta com fonte mono acima de
  título, emoji, degradê de fundo ou faixa colorida à esquerda de cartão.
- **Falha de teste no CI é do código ou do teste, nunca "instabilidade".** O
  GitHub cobra cada minuto de rodada repetida. Asserção do Jev confere um fato
  só, concreto e visível na tela que ele vê: role até o elemento antes, e meça
  no código o que é pequeno demais para olho (barra de 4 px, destaque de botão).
  Mudança de layout revisa os testes do Jev que rolam até um elemento. A única
  nova tentativa automática é a queda do serviço do Jev (`MODEL_PROVIDER_FAILED`,
  nenhuma asserção julgada), feita pelo próprio CI e só nos arquivos atingidos
  (`ferramentas/e2e-queda-do-jev.mjs`). Nunca suba `--retries` nem peça para
  rodar de novo na mão.
