"""Narra os vídeos "Como usar o Bopra" com o Kokoro (voz pm_alex, pt-BR).

    python3 tutoriais/narrar.py [id-do-video ...]

Lê tutoriais/public/<id>/roteiro.json (gerado por capturar.mjs) e grava, na
mesma pasta, fala-N.wav (uma por cena), fala-resumo.wav e manifesto.json, com a
duração de cada fala e o tempo de cada frase dentro dela (as legendas).

Cada frase é sintetizada sozinha e as frases são juntadas com uma pausa curta:
assim o tempo de cada legenda é exato, sem adivinhar pelo tamanho do texto.

O Kokoro (modelo e vozes sob Apache 2.0) roda local, sem custo por vídeo.
Dependências: pip install kokoro-onnx soundfile numpy. O modelo
(kokoro-v1.0.onnx e voices-v1.0.bin, ~350 MB) fica em tutoriais/.modelos/ e é
baixado na primeira vez.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf

AQUI = Path(__file__).resolve().parent
MODELOS = AQUI / '.modelos'
URL = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/'
VOZ, VELOCIDADE, PAUSA = 'pm_alex', 1.1, 0.24

# Como o locutor deve ler o que não é palavra comum.
PRONUNCIA = [
    (r'\bCtrl\b', 'Control'),
    (r'\bPDF\b', 'pê dê éfe'),
    (r'\bPOPs\b', 'pópis'),
    (r'\bRT\b', 'erre tê'),
    (r'(\d+),(\d+) ?°C', r'\1 vírgula \2 graus'),
]


def baixar():
    MODELOS.mkdir(exist_ok=True)
    for nome in ('kokoro-v1.0.onnx', 'voices-v1.0.bin'):
        destino = MODELOS / nome
        if not destino.exists():
            print(f'baixando {nome}…')
            urllib.request.urlretrieve(URL + nome, destino)


def frases(texto):
    return [f.strip() for f in re.split(r'(?<=[.!?:])\s+', texto.strip()) if f.strip()]


def falado(frase):
    for padrao, troca in PRONUNCIA:
        frase = re.sub(padrao, troca, frase)
    return frase


def narrar(kokoro, texto):
    """Devolve (amostras, taxa, [(inicio, fim, frase)])."""
    partes, legendas, t, taxa = [], [], 0.0, 24000
    for i, frase in enumerate(frases(texto)):
        audio, taxa = kokoro.create(falado(frase), voice=VOZ, speed=VELOCIDADE, lang='pt-br')
        # Corta o silêncio das pontas para a pausa entre frases ser sempre a mesma.
        sinal = np.nonzero(np.abs(audio) > 0.003)[0]
        if len(sinal):
            audio = audio[max(0, sinal[0] - int(0.09 * taxa)): sinal[-1] + int(0.06 * taxa)]
        if i:
            partes.append(np.zeros(int(PAUSA * taxa), dtype=np.float32))
            t += PAUSA
        legendas.append((round(t, 3), round(t + len(audio) / taxa, 3), frase))
        partes.append(audio.astype(np.float32))
        t += len(audio) / taxa
    return np.concatenate(partes), taxa, legendas


def main():
    from kokoro_onnx import Kokoro

    baixar()
    kokoro = Kokoro(str(MODELOS / 'kokoro-v1.0.onnx'), str(MODELOS / 'voices-v1.0.bin'))
    pastas = [AQUI / 'public' / i for i in sys.argv[1:]] or sorted(p.parent for p in (AQUI / 'public').glob('*/roteiro.json'))
    for pasta in pastas:
        roteiro = json.loads((pasta / 'roteiro.json').read_text(encoding='utf-8'))
        for i, cena in enumerate(roteiro['cenas'], 1):
            audio, taxa, legendas = narrar(kokoro, cena['fala'])
            sf.write(pasta / f'fala-{i}.wav', audio, taxa)
            cena.update(audio=f"{roteiro['id']}/fala-{i}.wav", duracao=round(len(audio) / taxa, 3), legendas=legendas)
        audio, taxa, legendas = narrar(kokoro, roteiro['resumoFinal']['fala'])
        sf.write(pasta / 'fala-resumo.wav', audio, taxa)
        roteiro['resumoFinal'].update(audio=f"{roteiro['id']}/fala-resumo.wav", duracao=round(len(audio) / taxa, 3), legendas=legendas)
        (pasta / 'manifesto.json').write_text(json.dumps(roteiro, ensure_ascii=False, indent=2), encoding='utf-8')
        total = sum(c['duracao'] for c in roteiro['cenas']) + roteiro['resumoFinal']['duracao']
        print(f"{roteiro['id']}: {total:.1f} s de fala")


if __name__ == '__main__':
    main()
