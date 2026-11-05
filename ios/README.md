# Bopra · iOS

Aplicativo nativo SwiftUI para iOS 17+, com login pela API, seleção de unidade,
produção, validades, temperaturas, visitas/checklists, fichas técnicas,
documentos, perdas e consulta da equipe. Os registros ficam no SwiftData e
seguem a fila de sincronização da conta.

## Identidade Bopra

O novo aplicativo usa `br.com.bopra`, a extensão usa `br.com.bopra.widgets` e o
grupo compartilhado é `group.br.com.bopra`. A marca pública e o logo são Bopra.
O projeto gerado agora é `Bopra.xcodeproj`; o scheme/targets técnicos `Saniflow`
e pacote `SaniflowKit` permanecem para manter as referências de build/testes.
Serviços Keychain, chaves de sessão e nomes de arquivos de banco legados não
foram renomeados ou apagados. O bundle ID novo cria um sandbox próprio e não
migra automaticamente o banco de outro aplicativo/bundle instalado.
Links `bopra://` e QR novos são emitidos; o parser mantém leitura dos links
legados `saniflow://` e `app.saniflow.com.br/l/` para histórico.

A configuração Release usa a API `https://api.bopra.com.br` e o site
`https://bopra.com.br` (política de privacidade e termos). O QR da etiqueta e os
links que abrem o app usam `app.bopra.com.br`.

## Teste local

Na raiz, execute o servidor local:

```bash
cd api
npm run local:simulado
```

A API responde em `http://localhost:8080`. A conta fictícia é
`teste@example.invalid`, senha `LocalTeste123!`. Este ambiente usa a API real
com Auth e persistência downstream simulados; não comprova autenticação real
em Supabase nem pagamento real. O portal acompanha os mesmos dados em
`http://localhost:4173/portal/`.

Em um Mac com Xcode 16+ e XcodeGen:

```bash
cd ios
xcodegen generate
open Bopra.xcodeproj
```

O simulador alcança o servidor do Mac por `localhost`. Configure
`SANIFLOW_API_URL` nos build settings se precisar mudar a base. Em Debug,
o scheme também aceita a variável de ambiente `SANIFLOW_API_URL`, por exemplo
`http://192.168.1.10:8080` para um servidor em outro computador da rede. No
iPhone físico, `localhost` é o próprio telefone: use o endereço LAN do servidor.
A URL deve conter apenas esquema, host e porta, sem `/v1`, credenciais ou query.
O login informa a base ativa; uma base inválida bloqueia a entrada.

As exceções ATS são limitadas à conexão local, conforme a
[documentação da Apple](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking).
Ao preparar publicação, configure a base HTTPS do ambiente contratado.

## Build e testes

```bash
xcodebuild build -project Bopra.xcodeproj -scheme Saniflow \
  -destination 'platform=iOS Simulator,name=iPhone 16,OS=latest' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-
xcodebuild test -project Bopra.xcodeproj -scheme Saniflow \
  -destination 'platform=iOS Simulator,name=iPhone 16,OS=latest' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- \
  -resultBundlePath build/Testes.xcresult
cd SaniflowKit
swift test
```

O scheme executa testes unitários e um teste de interface que entra em
demonstração, escolhe a unidade, registra um lote e abre seu rastreio sem
impressora. O teste de interface reinicia somente a sessão via
`SANIFLOW_UI_RESET_SESSION=1` (apenas Debug); os bancos existentes são preservados.
Os testes de login usam transporte HTTP controlado e verificam a importação
inicial antes de autenticar, rejeição de senha e falha de snapshot.

Para o teste de interface autenticado em localhost, mantenha a API iniciada e
adicione `SANIFLOW_TEST_LOCALHOST=1` ao comando `xcodebuild test`. O scheme passa
esse build setting ao runner. O teste entra com a conta local, seleciona a
unidade, registra um lote e confirma o mesmo código no snapshot HTTP do servidor.
Sem essa opção ele retorna `XCTSkip` explicitamente; o fluxo em demonstração
permanece independente do servidor.

O CI existente executa `swift test`, build e testes do app em macOS e exporta
`Saniflow-simulador.zip`. O zip contém um `.app` para simulador; instalar em
iPhone exige assinatura Apple e build para aparelho. Windows não possui Xcode,
SDK nem simulador iOS: alterações feitas aqui precisam dessa validação macOS.

## Produção e Etiquetar

A aba **Produção** abre o **Etiquetar** (`TelaEtiquetar.swift`), o mesmo fluxo do
portal e do Android: busca, chips de categoria e "Mais usados", −/+ em cada produto
e uma revisão com a conservação e a validade calculada pela regra do produto.
"Gerar N etiquetas" registra um lote por produto (a quantidade do lote é o número
de etiquetas), conta as etiquetas no lote e monta um PDF só, uma etiqueta por
página em 60 × 40 ou 100 × 50 mm (`Pdf/EtiquetasEmPdf.swift`, com o desenho da
prévia). O PDF sai pelo AirPrint ou é compartilhado com o aplicativo da
impressora. O cadastro de produto tem chips de categoria e "Salvar e cadastrar
outro", e a lista de produtos filtra por categoria. Em **Validades**, "Selecionar" marca vários
lotes e reimprime de uma vez num PDF só, com o motivo pedido uma vez (exigido
quando o lote já tem etiqueta) e registrado no histórico de cada lote.

"Registrar lote passo a passo" (`TelaNovoLote.swift`) registra produto,
conservação, quantidade, armazenamento, autoria e validade. O código inicial
exige uma faixa reservada pelo servidor; os demais códigos da faixa podem ser
usados offline. O limite é 999 códigos por unidade e dia. Depois de registrar, o
app abre o rastreio e tenta sincronizar.

**Impressão direta na térmica.** Com uma impressora padrão em Impressoras, o
Etiquetar e a reimpressão em Validades oferecem "Impressora térmica" ao lado do PDF
e mandam as etiquetas para a fila (`TelaFilaDeImpressao`), que imprime item a item,
conta cada etiqueta no lote quando ela sai e registra a reimpressão com o motivo.
No iPhone, a térmica chega por Bluetooth LE (sem MFi, o Bluetooth clássico não está
disponível) ou pela rede Wi-Fi na porta 9100; cada impressora guarda a linguagem
(ZPL, EPL/PPLB, ESC/POS ou CPCL), e a etiqueta de 60 × 40 mm cabe nas três que
posicionam por ponto, como no Android. Links `saniflow://impressao/...` são ignorados.

**Link universal.** O QR da etiqueta (`https://app.bopra.com.br/l/<lote>`) abre o
rastreio no app (entitlement `applinks:app.bopra.com.br`). O servidor publica
`/.well-known/apple-app-site-association` com `APPLE_APP_ID` (`<Team ID>.br.com.bopra`,
em `infra/deploy`); sem ele, o QR abre a página web do lote. O schema, os contadores e históricos anteriores permanecem no
banco, sem migração destrutiva. As Live Activities ativas acompanham resfriamento
e visita; atividades antigas de impressão são encerradas na abertura.

## Dados e acesso

- Token no Keychain; preferências da sessão no grupo compartilhado com widgets.
- Cada conta possui seu arquivo de banco; demonstração tem arquivo separado.
- Login só abre a sessão depois de importar um snapshot válido.
- Troca de unidade ou conta reinicia todas as pilhas de navegação.
- Cada aba preserva seu próprio histórico enquanto a unidade permanece a mesma.
- Quem não tem unidade pode atualizar a lista ou sair da conta.
- Sair mantém registros e fila offline no banco da conta original.
- Perfis e permissões continuam validados no repositório e no servidor.

O `.xcodeproj` é gerado a partir de `project.yml`. O pacote `SaniflowKit` contém
as regras de domínio em Swift puro e seus testes independentes de simulador.
