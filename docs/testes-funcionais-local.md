# PR #7 — testes funcionais em localhost

## Iniciar

```powershell
cd C:\Users\Lucass\Desktop\saniflow\api
npm ci --ignore-scripts
npm run local:simulado
```

Site: http://localhost:4173/ · Portal: http://localhost:4173/portal/ · API: http://localhost:8080/health.
Entre com `teste@example.invalid` / `LocalTeste123!`.
Use dados fictícios. O servidor escuta somente `127.0.0.1`.

O ambiente executa Fastify, validação dos contratos, cookies HttpOnly, CSRF,
login web/móvel, snapshots e alterações. O downstream Auth/PostgREST é uma fixture
em memória; dados operacionais, versões, faixas de lote e avaliação comercial
persistem em `tmp/localhost/state.json`. Não prova RLS/PostgreSQL, SMTP ou Stripe.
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

PDFs/fotos podem ser produzidos localmente pelos apps, mas envio/restauração de
arquivos no servidor fixture, recuperação por e-mail e convites de equipe não
estão implementados nesse modo. A API devolve erro; não confirma sucesso falso.
As permissões reais por perfil e limite de membros precisam do Supabase completo.

## Android

Debug aponta a `http://10.0.2.2:8080`. Para dispositivo USB ou emulador com endereço
`localhost`, configure a URL no build e execute `adb reverse tcp:8080 tcp:8080`.
Login e produção usam a mesma conta/API do portal. Release continua exigindo
configuração HTTPS e assinatura próprias antes de distribuição.

## iOS

No Mac: `cd ios`, `xcodegen generate`, abra `Saniflow.xcodeproj` e rode o scheme
Saniflow em simulador. `SANIFLOW_API_URL` permite configurar o servidor; localhost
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
e reservas únicas de lote. Esses testes são contratos da fixture, não homologação
dos serviços reais. Os demais testes da API preservam os contratos de produção.

A PR permanece em rascunho. A rodada `e4c08cf` atingiu os gates de carga SQL e
HTTP; rodadas anteriores excederam os limites sem mudança de backend entre elas.
Essa variação está registrada nas evidências; nenhuma execução estima a VPS
futura e os critérios não foram relaxados.
