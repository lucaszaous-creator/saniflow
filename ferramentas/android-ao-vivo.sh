#!/usr/bin/env bash
# Ciclo de edição ao vivo no emulador: compila o debug, instala e abre a tela.
#
#   ferramentas/android-ao-vivo.sh                # reinstala e abre o início
#   ferramentas/android-ao-vivo.sh visitas        # reinstala e abre uma rota (Rotas.kt)
#   ferramentas/android-ao-vivo.sh --print        # só tira um print da tela atual
#
# Sobe o emulador Bopra_Pixel se nenhum aparelho estiver conectado. O print vai
# para android/build/ao-vivo.png.
set -euo pipefail

raiz="$(cd "$(dirname "$0")/.." && pwd)"
sdk="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
adb="$sdk/platform-tools/adb.exe"
pacote="br.com.bopra.debug"
atividade="br.com.saniflow.MainActivity"
print="$raiz/android/build/ao-vivo.png"

tirar_print() {
  mkdir -p "$(dirname "$print")"
  "$adb" exec-out screencap -p > "$print"
  echo "print: $print"
}

if ! "$adb" get-state >/dev/null 2>&1; then
  echo "subindo o emulador Bopra_Pixel..."
  "$sdk/emulator/emulator.exe" -avd Bopra_Pixel -no-boot-anim >/dev/null 2>&1 &
  "$adb" wait-for-device
  until [ "$("$adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do sleep 2; done
fi

if [ "${1:-}" = "--print" ]; then
  tirar_print
  exit 0
fi

export JAVA_HOME="${JAVA_HOME_17:-C:/Program Files/Java/jdk-17}"
export ANDROID_HOME="$sdk"
(cd "$raiz/android" && ./gradlew.bat installDebug -q)

"$adb" shell am force-stop "$pacote"
if [ -n "${1:-}" ]; then
  "$adb" shell am start -n "$pacote/$atividade" -e br.com.bopra.ROTA "$1" >/dev/null
else
  "$adb" shell am start -n "$pacote/$atividade" >/dev/null
fi

sleep 5
tirar_print
