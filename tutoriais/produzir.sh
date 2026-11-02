#!/usr/bin/env bash
# Produz os vídeos "Como usar o Bopra": captura as telas, narra e renderiza.
#   tutoriais/produzir.sh [id-do-video ...]
# PYTHON aponta para o Python com kokoro-onnx (padrão: python3). README.md explica a preparação.
set -euo pipefail
cd "$(dirname "$0")"
node capturar.mjs "$@"
"${PYTHON:-python3}" narrar.py "$@"
node renderizar.mjs "$@"
