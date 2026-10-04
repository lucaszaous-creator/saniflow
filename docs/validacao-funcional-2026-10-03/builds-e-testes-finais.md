# Builds e testes adicionais da PR #7

Esta atualização complementa a rodada inicial do Jev, cujos pedidos, respostas e
hashes permanecem preservados. A avaliação do Jev não foi reaplicada aos ajustes
posteriores de interoperabilidade móvel, foco de formulário e assinatura iOS.

## Validação local em Windows

- API: 110 testes aprovados, zero falhas ou exclusões, execução serial.
  Saída completa em `api-testes-final.txt`.
- Portal: dez cenários aprovados no Edge headless, incluindo login/cookie,
  consentimento, avaliação/troca/cancelamento de plano, persistência, medição,
  lote e layout de 390 px. Execução repetida após normalização dos dados móveis.
- Android: debug e release sem assinatura compilados; lint sem erros.
  44 testes de unidade aprovados; um teste de Supabase real exige ativação própria.
- Android 16/API 36: 13 testes instrumentados aprovados, zero falhas ou exclusões.
  Incluem interface Compose, produção/rastreio, login na API localhost,
  importação Room, registro offline, sincronização Ktor e confirmação HTTP.
  XML completo em `android-api36-testes.xml`.

O runtime estável Android API 36 foi instalado de arquivos oficiais Google,
verificados pelo SHA-1 publicado. O SDK API 37 existente foi preservado.

| Artefato Android | SHA-256 |
| --- | --- |
| `android/app/build/outputs/apk/debug/app-debug.apk` | `FB8814ABB702FC5A36652BFEA9C197C194533321426DA9865A7D911C86784375` |
| `android/app/build/outputs/apk/release/app-release-unsigned.apk` | `90D8CE58E1C672A15BD80645D064776934CB950194B7F07A2E03EAFEF8F7D7E3` |

## iOS em macOS

O Windows não executa Xcode: a consulta de simuladores pelo Build iOS Apps
retornou `xcrun ENOENT`. Build e testes são executados no runner macOS, com API
fixture em localhost e assinatura ad hoc para exercitar o Keychain real do
simulador. Não requer certificado de distribuição ou compra de conta Apple.

O commit `e9a39d4` compilou o app e aprovou 52 testes unitários, incluindo
Keychain, login e snapshot inicial, além de 161 testes do SaniflowKit. O teste
de demonstração passou. O teste autenticado dessa rodada falhou porque o
diálogo do sistema `Save Password?` cobria a seleção de unidade. O teste passou
a dispensar especificamente esse diálogo, preservando o AutoFill do app.
Essa rodada permaneceu registrada como falha, sem reduzir as asserções.

Na revisão `e4c08cf`, build e todos os testes do app passaram: 52 unitários e
dois de interface, zero falhas e zero exclusões, no iPhone 16/iOS 26.2 Simulator.
O teste autenticado levou 21,818 s e confirmou no snapshot HTTP o código do lote
criado pela interface. O teste de demonstração levou 25,249 s. O resumo nativo
exportado pelo Xcode está em `ios-resumo-testes.json` (54 aprovados).

O artefato `saniflow-ios-simulador` do
[CI e4c08cf](https://github.com/lucaszaous-creator/saniflow/actions/runs/37166559737)
contém `Saniflow-simulador.zip`, um `.app` para simulador ARM64, não um `.ipa`
para instalação em iPhone físico. SHA-256 do ZIP interno:
`2D54A036C0D8B77DB44EB98AEF6E1605CA4AD9F5D7F6C4917D3F804D800E8B24`.

## Carga e limites

No [CI do commit e9a39d4](https://github.com/lucaszaous-creator/saniflow/actions/runs/37165763738),
265/267 checks PostgreSQL passaram. Os dois critérios de desempenho falharam:
SQL p95 2237,222/2329,187 ms acima de 2000 ms; HTTP p95 5157,97 ms acima de
5000 ms. Não houve erros de resposta, vazamentos ou snapshots incompletos
detectados na carga. O cenário usa 20 empresas, 200 unidades, 100 mil registros
e 50 usuários concorrentes em runner Linux de duas CPUs; não estima uma VPS.
O [Supabase completo em localhost](https://github.com/lucaszaous-creator/saniflow/actions/runs/37165763700)
passou nessa revisão.

Na rodada `e4c08cf`, os 267/267 checks PostgreSQL e 100/100 casos HTTP passaram:
SQL p95 1431,029/1540,811 ms; HTTP p95 3085,45 ms, sem erros ou vazamentos
detectados. Supabase completo localhost também passou. O backend não foi
alterado entre essas duas rodadas: a variação observada não constitui correção
de desempenho nem comprovação de capacidade de uma VPS. Os limites dos gates
permaneceram os mesmos.

O acesso localhost opera com conta e serviços externos simulados; o estado
operacional e comercial persiste em JSON. A cobrança não movimenta dinheiro.
Impressão foi retirada dos fluxos ativos. A PR permanece em rascunho, e nenhuma
VPS, domínio ou publicação foi contratada. Aparelhos físicos, distribuição nas
lojas, autorização de membros reais e infraestrutura de produção continuam
fora desta homologação local.
