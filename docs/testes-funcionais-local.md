# PR #7 — testes funcionais em localhost

## Iniciar

```powershell
cd C:\Users\Lucass\Desktop\saniflow\api
npm ci --ignore-scripts
$env:BOPRA_LOCAL_STATE_PATH = 'redesign-state.json'
npm run local:simulado
```

Site: http://localhost:4173/ · Portal: http://localhost:4173/portal/ · API: http://localhost:8080/health.
Entre com `teste@example.invalid` / `LocalTeste123!`.
Use dados fictícios. O servidor escuta somente `127.0.0.1`.

O ambiente executa Fastify, validação dos contratos, cookies HttpOnly, CSRF,
login web/móvel, snapshots e alterações. O downstream Auth/PostgREST é uma fixture
em memória; dados operacionais, contas individuais com hashes scrypt, vínculos,
versões, faixas de lote, auditoria e avaliação comercial persistem em
`tmp/localhost/redesign-state.json` no roteiro acima. Sem a variável, usa
`tmp/localhost/state.json`. A revisão visual usa a base separada porque sucessivas
instalações de teste consumiram as reservas diárias de códigos na base anterior;
o histórico foi preservado e o limite de 999 códigos por unidade/dia foi mantido.
A variável só aceita arquivos JSON dentro de `tmp/localhost`.
Senhas e tokens de sessão não são gravados em texto
nesse arquivo. Não prova RLS/PostgreSQL, SMTP ou Stripe.
Para esses componentes use o roteiro Supabase completo em `infra/deploy/README.md`
e os testes de integração existentes. Sessões são revogadas ao reiniciar.

## Roteiro manual

1. Abra o site e selecione um dos planos; entre pelo portal.
2. Confirme unidade/equipe e navegue por rotinas, ações, agenda, relatórios,
   lotes, temperaturas, documentos e fichas. As telas vazias oferecem cadastro.
3. Cadastre um produto e uma medição; recarregue e confira os valores.
4. Registre um lote com quantidade e conservação; consulte validade/rastreio.
   Esta fase não oferece impressão ou configuração de impressoras.
5. Revise o plano, confirme a avaliação simulada e confira o prazo de 14 dias.
6. Troque de plano e confira que o prazo original permanece. Criar uma segunda
   unidade exige Profissional/Rede; retornar ao Essencial com duas unidades é recusado.
7. Agende cancelamento e desfaça-o; nenhuma fatura ou pagamento é inventado.
   Ao vencer a avaliação, a fixture exige Stripe sandbox para validar renovação.
8. Saia e confirme que dados privados exigem novo login. Reinicie o servidor,
   entre novamente e confira os registros persistidos.

## Criar e administrar membros

No portal, abra **Equipe e membros → Convidar pessoa**. Informe nome, e-mail
fictício, perfil, unidades e módulos; não há senha. O convite aparece em
**Convites pendentes** e o e-mail cai na caixa local (`http://localhost:8291`,
chave em `tmp/localhost/local-mail.key`). Abra o link numa janela privada, escolha
a senha (12 a 128 caracteres, com maiúscula, minúscula, número e símbolo) e o
portal entra com a conta nova sem encerrar a sessão do administrador. **Reenviar**
troca o link (o anterior deixa de valer) e **Cancelar** invalida o convite. A conta
também pode entrar no app Android.

Responsável técnica e nutricionista têm acesso de gestão a todas as unidades.
Equipe da cozinha trabalha apenas nas unidades e módulos atribuídos. Cliente
consulta esses módulos sem gravar alterações. **Produção, produtos e validades**
usa a permissão `validades` para registrar produtos e lotes. **Consulta ao catálogo**
mantém a chave histórica `etiquetagem` para leitura; sozinha, não autoriza criação
de lotes nem reserva de códigos.

Os contadores mostram membros e unidades ativos da organização. O administrador
também conta: no Essencial, ele e mais duas pessoas completam os três membros.
Editar, desativar e reativar ficam no cartão de cada pessoa. A desativação revoga
o acesso local autenticado; reativação e redução de plano conferem o uso. O servidor
protege o último administrador ativo, versões e reentregas da mesma operação.
**Gerenciar unidades** abre o cadastro de unidades; o plano limita novas unidades.

PDFs/fotos podem ser produzidos localmente pelos apps, mas envio/restauração de
arquivos no servidor fixture, recuperação por e-mail e convites de equipe não
estão implementados nesse modo. A API devolve erro; não confirma sucesso falso.
Permissões, criação de membros e limites funcionam na fixture local. As garantias
de RLS e o provisionamento de contas Supabase são verificações distintas, com a
configuração e os testes próprios do backend de produção.

## Android

Debug aponta a `http://10.0.2.2:8080`. Para dispositivo USB ou emulador com endereço
`localhost`, configure a URL no build e execute `adb reverse tcp:8080 tcp:8080`.
Login e produção usam a mesma conta/API do portal. Release continua exigindo
configuração HTTPS e assinatura próprias antes de distribuição.

O emulador Android usa 1284 × 2778 pixels e densidade 480, equivalentes a
428 × 926 dp na área total: a proporção solicitada do iPhone 13 Pro Max,
executando Android API 36. A interface usa painéis brancos, listas compactas,
verde nas ações e cinco abas. **Minha conta → Trocar unidade** permite voltar à carteira.
**Produção** abre o Etiquetar: escolha os produtos com −/+, revise e imprima; **Registrar lote passo a passo** percorre Produto → Prazo → Quantidade, com revisão antes da gravação.
A apresentação do primeiro acesso pode ser pulada em **Agora não** e reaberta em
**Conhecer o app**. O aplicativo guarda a conclusão por perfil neste aparelho.
Em **Todos os módulos**, a dashboard expande os acessos de gestão.
Os cadastros e detalhes usam o [padrão visual compartilhado](redesign-android/padrao-visual.md),
com logo, filtros, busca e progresso real nas ações. No checklist, selecione uma
resposta, escreva uma observação e avance: o texto deve continuar no registro.
Ao criar uma ficha, preencha receita, insumo e preparo, recrie a Activity e confira
que o rascunho permanece antes de salvar. Essa retenção usa o ViewModel da rota;
não é uma promessa de restauração após encerrar o processo.
Em Temperaturas, **Iniciar resfriamento** pede preparação e temperatura inicial;
meta/prazo são editáveis. Registre a leitura e confira o processo antes de concluir.
Quando uma leitura da carteira falha, **Tentar novamente** reutiliza a sessão;
uma falha posterior preserva as unidades já disponíveis offline.

As capturas e verificações desta composição ficam em [redesign Android](redesign-android/README.md).

## iOS

No Mac: `cd ios`, `xcodegen generate`, abra `Bopra.xcodeproj` e rode o scheme
`Saniflow` em simulador (nome interno do scheme). `SANIFLOW_API_URL` permite configurar o servidor; localhost
8080 é o padrão desta etapa. Os testes incluem navegação, login/snapshot e produção.
No iPhone físico, localhost aponta ao telefone; será necessário um servidor
acessível na rede e configuração própria. O servidor Windows desta etapa só aceita
loopback; não foi aberto à rede nem houve teste em iPhone físico.

O Build iOS Apps foi usado para consultar simuladores no Windows: `xcrun ENOENT`.
O runner macOS comprovou build e 54 testes do app (52 unitários e dois de
interface), incluindo login, produção e confirmação do lote no snapshot HTTP.
O ZIP contém um app de simulador ARM64; não é distribuição para iPhone físico.
As evidências completas estão em
[builds e testes finais](validacao-funcional-2026-10-03/builds-e-testes-finais.md).

## Verificações automatizadas

```powershell
cd api
npm run check
node --test --test-concurrency=1 test/*.test.js
```

`localhost.test.js` cobre login/CSRF/logout, persistência após reinício,
conflito/reentrega/escopo, avaliação/troca/cancelamento/expiração, limites de unidades
e reservas únicas de lote. `local-members.test.js` acrescenta logins individuais,
perfil/módulos, isolamento entre organizações, criação concorrente, limite de
membros, último administrador, desativação e persistência sem senhas/tokens.
Esses testes são contratos da fixture, não homologação
dos serviços reais. Os demais testes da API preservam os contratos de produção.

A entrega e os checks de integração são acompanhados na PR #7. A rodada `e4c08cf` atingiu os gates de carga SQL e
HTTP; rodadas anteriores excederam os limites sem mudança de backend entre elas.
Essa variação está registrada nas evidências; nenhuma execução estima a VPS
futura e os critérios não foram relaxados.
