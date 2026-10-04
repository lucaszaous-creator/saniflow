# Android: distribuição preparada no Windows

## Identidade aprovada

Bopra será um **app próprio**, independente dos outros aplicativos que o
titular já publicou. O pacote de produção é `br.com.bopra`, versão inicial
`versionCode=1`, `versionName=0.1.0`; debug é `br.com.bopra.debug`.
O nome e a marca atuais são Bopra. Nada foi cadastrado, substituído ou
publicado no Play Console por esta preparação local.

O namespace de recursos é `br.com.bopra`. Pacotes/classes Kotlin, schema Room,
nomes de bancos, aliases de credencial e headers de protocolo legados foram
mantidos para preservar referências e histórico. O novo applicationId cria
sandbox separado: os dados do pacote antigo não são removidos nem transferidos
automaticamente. O snapshot recupera os registros já sincronizados da conta;
filas ainda offline continuam no aplicativo que as criou.

## Construção e inspeção

Com JDK 17, Android SDK 36 e Python instalados, na raiz:

```powershell
$env:JAVA_HOME = 'C:/Program Files/Java/jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk"
./ferramentas/android-release.ps1
```

O comando constrói AAB e APK release com R8 e redução de recursos, sem ADB,
login ou alteração de dados do emulador. `android-release-inspecionar.py` lê
o manifesto **dentro do AAB protobuf**, confere versão/pacote e CRC de todas as
entradas, recusa pacote debug/backup/rede local e registra tamanho e SHA-256.
Se houver assinatura, usa `jarsigner -verify` para conferir criptograficamente;
um bloco de assinatura presente não basta. Não valida políticas do Play,
alcance de URLs ou acesso ao servidor.

| Artefato | Local |
|---|---|
| AAB release | `android/app/build/outputs/bundle/release/app-release.aab` |
| APK debug instalável | `android/app/build/outputs/apk/debug/app-debug.apk` |
| APK release | `android/app/build/outputs/apk/release/` |
| Inspeção gerada | `tmp/android-release/inspection.json` |
| Evidência desta execução | `docs/preparacao-local/android-release-resultados.json` |

## Assinatura de upload

A chave de release é externa ao Git. Não foram pesquisadas chaves/senhas
existentes na máquina. Configure os quatro valores no ambiente ou um arquivo
externo apontado por `SANIFLOW_SIGNING_PROPERTIES`:

```properties
# Exemplo estrutural, não copiar como credencial pronta. Use / no caminho Windows.
storeFile=C:/caminho-fora-do-repositorio/bopra-upload.jks
storePassword=definida-pelo-titular
keyAlias=bopra-upload
keyPassword=definida-pelo-titular
```

```powershell
$env:SANIFLOW_SIGNING_PROPERTIES = 'C:/caminho-fora-do-repositorio/upload.properties'
./ferramentas/android-release.ps1 -Signed
```

O Gradle recusa qualquer conjunto parcial, keystore/arquivo dentro do repositório
ou caminho relativo. O modo assinado exige `--no-configuration-cache`, aplicado
pelo script. Senhas não devem ir para comandos, Git, logs ou relatórios.
Depois de definir a chave própria de upload, o titular precisa guardar uma cópia
segura do keystore e das credenciais fora da máquina de desenvolvimento.
A chave/certificado cadastrados no Play devem corresponder a este aplicativo;
o certificado debug é exclusivo para testes locais.

## O que permanece externo

- Endpoints HTTPS atuais são endereços previstos; ainda sem VPS/domain online.
- Registro próprio de Bopra, Play App Signing e envio/revisão no Play Console.
- Decisão de testes exigidos pela própria conta/aplicativo no console, sem
  presumir dispensa por haver outros aplicativos publicados.
- Teste em aparelho Android físico; esta etapa de empacotamento não usa ADB.
- Homologação de fotos, notificações, PDF e atualização com o backend publicado.
- Build iOS assinado/dispositivo Apple depende de macOS e credenciais Apple.

## Resultado local desta rodada

- AAB e APK release sem assinatura, APK debug instalável: build aprovado.
- 195 testes do domínio aprovados; Android: 44 aprovados e 1 teste opt-in
  Supabase não executado, sem falhas. Lint: 0 erros, 48 avisos.
- Seis verificações negativas aprovadas: assinatura exigida ausente, conjunto
  de credenciais parcial, origem HTTP de release, AAB unsigned exigindo assinatura,
  package incorreto e versionCode incorreto. Nenhuma chave foi gerada.
- O próprio helper PowerShell foi executado com sucesso e inspecionou o AAB real.
- Bopra debug instalado no emulador API 36 **junto** do pacote antigo, sem wipe
  ou desinstalação. Login em demonstração, escolha de unidade, início e apresentação
  foram percorridos. Display 1284×2778, density 480, fonte 1.0.
- As capturas abaixo usam **DEMO Vila Nova**, dados fictícios. Nenhuma autenticação
  real da API nem nova rodada instrumentada foi executada nesta etapa de marca.
- iOS: 83 arquivos passaram na conferência estática; entitlements/plists e JSON
  de assets válidos, AppIcon RGB 1024×1024 sem alpha, dois testes de rotas novos
  preparados. Build/testes SwiftUI da nova marca aguardam macOS; não foram
  executados no Windows.

[Início Bopra](bopra-home.png) · [Login](bopra-login.png) ·
[Apresentação](bopra-apresentacao.png) · [Resultados completos](android-release-resultados.json).

## Referências

[Assinatura e chaves](https://developer.android.com/studio/publish/app-signing) ·
[Versionamento](https://developer.android.com/studio/publish/versioning) ·
[Formato XmlNode do AOSP](https://github.com/aosp-mirror/platform_frameworks_base/blob/master/tools/aapt2/Resources.proto).
