#!/usr/bin/env bash
# Emulador Android dos testes instrumentados no CI (job `android-aparelho` de
# .github/workflows/verificacao.yml). Roda no ubuntu do GitHub com KVM.
#
#   ferramentas/emulador-android.sh instalar   # emulador e imagem, com nova tentativa no download
#   ferramentas/emulador-android.sh versao     # versão do emulador, para a chave do cache do AVD
#   ferramentas/emulador-android.sh preparar   # sem AVD em cache: cria, liga a frio e grava o snapshot
#   ferramentas/emulador-android.sh ligar      # liga do snapshot, sem gravar por cima, e espera o boot
#   ferramentas/emulador-android.sh registros  # logcat e saída do emulador, para a falha
#
# O AVD fica em cache com o snapshot de boot rápido (~/.android/avd): sem
# cache, o primeiro boot é a frio e o emulador grava o snapshot ao desligar, e
# o cache é salvo antes dos testes; com cache, liga do snapshot em segundos e
# não grava nada por cima. A chave leva a versão do emulador, porque snapshot
# de outra versão não carrega. O app e os testes compilam em paralelo, então
# o boot não entra no tempo da rodada.
#
# Falha de rede se trata aqui, no download (CLAUDE.md): o sdkmanager tenta de
# novo dentro do passo, e o teste nunca roda duas vezes.
set -euo pipefail

API="${API_EMULADOR:-34}"
# Imagem AOSP, sem os serviços do Google: o app não usa nenhum, e com eles o
# launcher, a interface do sistema e o assistente de configuração travavam no
# runner de 2 núcleos e abriam janelas de "não está respondendo" por cima do
# app, que perdia o foco no meio do teste. As capturas da Live Update (job
# `android-capturas`) pedem o Android 16 e escolhem a variante pela variável
# VARIANTE_EMULADOR, porque nem toda versão sai com a imagem AOSP pura.
VARIANTE="${VARIANTE_EMULADOR:-default}"
IMAGEM="system-images;android-$API;$VARIANTE;x86_64"
AVD=bopra-ci
SDK="${ANDROID_HOME:?ANDROID_HOME não definido}"
FERRAMENTAS="$SDK/cmdline-tools/latest/bin"
ADB="$SDK/platform-tools/adb"
EMULADOR="$SDK/emulator/emulator"
REGISTROS="${RUNNER_TEMP:-/tmp}/emulador"
mkdir -p "$REGISTROS"
# O avdmanager grava o AVD em $ANDROID_USER_HOME/avd quando o runner define
# essa variável, e o emulador procura primeiro em $ANDROID_AVD_HOME: fixar a
# pasta aqui faz os dois, e o cache do workflow, usarem ~/.android/avd.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"

instalar() {
  local tentativa
  for tentativa in 1 2 3; do
    if "$FERRAMENTAS/sdkmanager" --install emulator platform-tools "$IMAGEM" \
        < /dev/null > "$REGISTROS/sdkmanager.log" 2>&1; then
      return 0
    fi
    echo "::warning::sdkmanager falhou na tentativa $tentativa; tentando de novo"
    tail -n 5 "$REGISTROS/sdkmanager.log"
    sleep $((tentativa * 10))
  done
  cat "$REGISTROS/sdkmanager.log"
  return 1
}

versao() {
  sed -n 's/^Pkg.Revision=//p' "$SDK/emulator/source.properties"
}

# Travas que o emulador deixa no AVD (multiinstance.lock, snapshot.lock e
# afins). Se forem para o cache, o próximo boot acusa "A snapshot operation is
# pending" e sai; saem antes de guardar e antes de ligar.
limpar_travas() {
  find "$ANDROID_AVD_HOME/$AVD.avd" -name '*.lock' -prune -exec rm -rf {} + 2>/dev/null || true
}

iniciar() {
  limpar_travas
  nohup "$EMULADOR" -avd "$AVD" -no-window -gpu swiftshader_indirect -noaudio \
    -no-boot-anim -camera-back none -camera-front none -memory 2048 -cores 2 \
    -partition-size 2048 -no-metrics "$@" > "$REGISTROS/emulador.log" 2>&1 &
  echo $! > "$REGISTROS/emulador.pid"
}

esperar_boot() {
  local limite=$((SECONDS + 240))
  "$ADB" start-server > /dev/null
  until [[ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; do
    if (( SECONDS > limite )) || ! kill -0 "$(cat "$REGISTROS/emulador.pid")" 2>/dev/null; then
      echo "::error::O emulador não terminou o boot"
      tail -n 40 "$REGISTROS/emulador.log"
      return 1
    fi
    sleep 2
  done
}

desligar() {
  local pid
  pid="$(cat "$REGISTROS/emulador.pid")"
  "$ADB" emu kill > /dev/null 2>&1 || true
  for _ in $(seq 1 60); do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 1
  done
  echo "::warning::O emulador não desligou sozinho; o snapshot pode não ter sido gravado"
  kill "$pid" 2>/dev/null || true
}

preparar() {
  local inicio=$SECONDS
  [[ -f "$ANDROID_AVD_HOME/$AVD.avd/config.ini" && -f "$ANDROID_AVD_HOME/$AVD.ini" ]] && return 0
  echo no | "$FERRAMENTAS/avdmanager" create avd --force -n "$AVD" -k "$IMAGEM" -d pixel_6 -p "$ANDROID_AVD_HOME/$AVD.avd" > /dev/null
  # O pixel_6 pede 6 GB de dados e o runner tem pouco disco livre: os testes
  # cabem com folga em 2 GB, e o AVD menor também deixa o cache mais leve.
  sed -i '/^disk.dataPartition.size/d' "$ANDROID_AVD_HOME/$AVD.avd/config.ini"
  echo "disk.dataPartition.size=2G" >> "$ANDROID_AVD_HOME/$AVD.avd/config.ini"
  "$EMULADOR" -list-avds
  # Boot a frio uma vez: ao desligar, o emulador grava o snapshot que o cache
  # guarda para as próximas rodadas.
  iniciar
  esperar_boot
  desligar
  limpar_travas
  echo "::notice::AVD novo com snapshot em $((SECONDS - inicio)) s"
}

ligar() {
  local inicio=$SECONDS
  iniciar -no-snapshot-save
  esperar_boot
  "$ADB" shell settings put global window_animation_scale 0
  "$ADB" shell settings put global transition_animation_scale 0
  "$ADB" shell settings put global animator_duration_scale 0
  # Janela de erro de outro processo não rouba o foco do app em teste.
  "$ADB" shell settings put global hide_error_dialogs 1
  "$ADB" shell settings put secure anr_show_background 0
  "$ADB" shell input keyevent 82 || true
  # O logcat inteiro vai para arquivo e só sobe se o teste falhar.
  nohup "$ADB" logcat -v threadtime > "$REGISTROS/logcat.txt" 2>&1 &
  echo "::notice::Emulador pronto em $((SECONDS - inicio)) s"
}

registros() {
  echo "$REGISTROS"
}

case "${1:-}" in
  instalar) instalar ;;
  versao) versao ;;
  preparar) preparar ;;
  ligar) ligar ;;
  registros) registros ;;
  *) echo "uso: $0 instalar|versao|preparar|ligar|registros" >&2; exit 2 ;;
esac
