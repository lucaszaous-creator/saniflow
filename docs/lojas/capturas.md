# Capturas de tela para as lojas

## Tamanhos exigidos

| Loja | Aparelho | Tamanho (retrato) | Quantas | Observação |
| --- | --- | --- | --- | --- |
| App Store | iPhone 6,9" | 1320 × 2868 (iPhone 16 Pro Max) ou 1290 × 2796 | 1 a 10 | Obrigatório. A Apple reduz para os iPhones menores; não aceita 6,1" no lugar |
| App Store | iPad 13" | 2064 × 2752 (iPad Pro 13" M4) ou 2048 × 2732 | 1 a 10 | Obrigatório: o app declara iPad |
| Google Play | Telefone | 1080 × 1920 (16:9) | 2 a 8 | Cada lado entre 320 e 3840 px, e o lado maior no máximo o dobro do menor. **A tela de 1080 × 2400 dos Pixel atuais passa do dobro e é recusada** |
| Google Play | Gráfico de recursos | 1024 × 500 | 1 | Arte, não captura (ver [google-play.md](google-play.md)) |

Regras das duas lojas: nada de preço, de "grátis" ou de menção à outra
plataforma; a captura mostra o app em uso (não só a tela de entrada); a barra de
status limpa (9:41, bateria cheia).

## Quais telas

As capturas saem da demonstração (dados de exemplo da unidade Vila Nova), que
existe só nos builds de debug (Android) e Debug (iOS): a versão da loja não tem
demonstração. Ordem
sugerida, com o nome do arquivo que o teste de capturas do iOS já gera:

| # | Tela | iOS (`testCapturasDasTelas`) | Android |
| --- | --- | --- | --- |
| 1 | Início da cozinha | `02-inicio` | Início |
| 2 | Etiquetar: catálogo | `04-etiquetar-catalogo` | Produção |
| 3 | Etiquetar: revisão antes de imprimir | `06-etiquetar-revisao` | Produção > Revisar |
| 4 | Validades em semáforo | `09-validades` | Validades |
| 5 | Rastreio do lote | `11-rastreio` | Validades > um lote |
| 6 | Temperaturas | `12-temperaturas` | Temperaturas |
| 7 | Visita técnica (perfil RT) | não gerada pelo teste: capture à mão como "Responsável técnica" | Visitas |
| 8 | Impressoras | `07-impressoras` | Mais > Impressoras |

Não use `01-entrada` no iOS: o teste roda o build de Debug, que mostra a linha
"Teste local: ..." na tela de entrada.

## iOS: o que já existe e o que falta

**Existe:** o disparo manual do workflow **Verificação** com `capturas_ios`
marcado (Actions > Verificação > Run workflow) roda o
`testCapturasDasTelas` (`ios/SaniflowUITests/FluxoDeProducaoTests.swift`) e
sobe as 14 telas como artefato `bopra-ios-capturas` (3 dias), uma pasta para
iPhone e outra para iPad. Ele usa o **iPhone 16 (6,1")** e o iPad mais novo do
runner, de preferência o **iPad Air 11"**: servem para a avaliação visual, **não
têm o tamanho exigido pela loja**.

**Para o tamanho da loja**, num Mac com Xcode (o mesmo teste, em outros
simuladores):

```bash
cd ios && xcodegen generate
npm ci --ignore-scripts --prefix ../api && node ../api/scripts/localhost-server.mjs &   # igual ao CI
for aparelho in "iPhone 16 Pro Max" "iPad Pro 13-inch (M4)"; do
  xcrun simctl boot "$aparelho" 2>/dev/null || true
  xcrun simctl status_bar "$aparelho" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
  pasta="build/Capturas-loja/${aparelho// /-}"
  TEST_RUNNER_SANIFLOW_CAPTURAS=1 xcodebuild test -project Bopra.xcodeproj -scheme Saniflow \
    -destination "platform=iOS Simulator,name=$aparelho,OS=latest" -derivedDataPath build \
    -resultBundlePath "$pasta.xcresult" \
    -only-testing:SaniflowUITests/FluxoDeProducaoTests/testCapturasDasTelas SANIFLOW_TEST_LOCALHOST=1
  xcrun xcresulttool export attachments --path "$pasta.xcresult" --output-path "$pasta"
done
```

Os nomes dos simuladores mudam a cada Xcode: `xcrun simctl list devices
available` mostra os que existem. Confira o tamanho de cada imagem
(`sips -g pixelWidth -g pixelHeight arquivo.png`) antes de subir.

Para tirar do CI em vez do Mac, o passo "Fotografar as telas principais" do job
do iOS precisaria usar o `iPhone 16 Pro Max` e um iPad Pro 13" no lugar do
iPhone 16 e do iPad Air (mudança só no caminho do `capturas_ios`).

A tela da visita técnica (7): na demonstração, troque para "Responsável
técnica" em Mais > Minha conta > Ver a demonstração como, abra Visitas e use
`xcrun simctl io booted screenshot 07-visita.png`.

## Android: à mão no emulador

Não há teste de capturas no Android (os testes de `android/app/src/test` rodam
no Robolectric, sem imagem, e os de `androidTest` não fotografam). O caminho é o
emulador com tela 16:9:

```bash
# Uma vez: emulador 1080 × 1920 (o perfil pixel_2 tem essa tela)
sdkmanager "system-images;android-34;google_apis;x86_64"
avdmanager create avd -n Bopra_Loja -k "system-images;android-34;google_apis;x86_64" -d pixel_2
emulator -avd Bopra_Loja &
adb wait-for-device

# App de debug com a demonstração (não precisa de servidor)
cd android && ./gradlew :app:installDebug && cd ..
adb shell am start -n br.com.bopra.debug/br.com.saniflow.MainActivity

# Barra de status limpa
adb shell settings put global sysui_demo_allowed 1
adb shell am broadcast -a com.android.systemui.demo -e command enter
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0941
adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false
adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false

# Em cada tela da lista acima:
adb exec-out screencap -p > 01-inicio.png
```

Na tela de entrada, toque em "Explorar a cozinha de exemplo" e escolha a unidade
Vila Nova. `ferramentas/android-ao-vivo.sh --print` faz a mesma captura no
Windows (ele usa o `adb.exe` do SDK do Windows).

As capturas antigas de `docs/redesign-android/` são de um APK anterior e de
720 × 1558: não servem para a loja.
