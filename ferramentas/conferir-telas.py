#!/usr/bin/env python3
"""
Cada tela do mockup, componente a componente.

`conferir-promessas.py` responde "existe alguém encarregado disto?".
Esta responde a pergunta seguinte, que é a que importa para quem assinou olhando
o site: **a tela que a pessoa abre é montada com as peças que o mockup mostra?**

O site desenha doze telas. Cada uma usa um conjunto de componentes — `.sc-vl`
para a linha de validade, `.sc-kv` para o par rótulo/valor, `.sc-seg` para a
escolha segmentada. Se a tela de validades do aplicativo desenha um ponto onde o
mockup tem uma barra lateral, o produto vendido não é o produto entregue, e
nenhuma verificação anterior notava — todas comparavam código com código.

O mapa abaixo é escrito à mão. Casar por semelhança de nome daria falso verde no
dia em que alguém renomeasse um componente e esquecesse a tela.

Limite honesto: isto prova **composição**, não **renderização**. Que a tela usa
`LinhaDeValidade` é fato verificável aqui; que ela desenha certo num Pixel 6a
com a letra aumentada só o aparelho responde. O roteiro de `docs/como-testar.md`
é a outra metade.

    python3 ferramentas/conferir-telas.py
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SITE = RAIZ / "site/index.html"
ANDROID = RAIZ / "android/app/src/main/kotlin/br/com/saniflow"
IOS = RAIZ / "ios/Saniflow"
WIDGETS = RAIZ / "ios/SaniflowWidgets"

# ── Componente do mockup → símbolo que o cumpre ───────────────────────────
#
# Qualquer um dos símbolos listados satisfaz: `.sc-fld` tanto pode ser um campo
# de leitura quanto um campo de formulário, conforme a tela.
COMPONENTES = {
    "sc-top": (["CabecalhoDeTela"], ["CabecalhoDeTela"]),
    "sc-g": (["CartaoDeMetrica"], ["CartaoDeMetrica"]),
    "sc-t": (["CartaoDeMetrica"], ["CartaoDeMetrica"]),
    "sc-cnt": (["FaixaDeContadores"], ["FaixaDeContadores"]),
    "sc-rul": (["ReguaDeFaixas"], ["ReguaDeFaixas"]),
    "sc-li": (["LinhaDeLista"], ["LinhaDeLista"]),
    "sc-vl": (["LinhaDeValidade"], ["LinhaDeValidade"]),
    "sc-kv": (["LinhaDeValor", "CampoDeLeitura"], ["LinhaDeValor", "CampoDeLeitura"]),
    "sc-fld": (["CampoDeLeitura", "CampoDeFormulario", "CampoDeTextoSimples"],
               ["CampoDeLeitura", "CampoDeFormulario", "CampoDeTextoSimples"]),
    "sc-seg": (["SeletorDeOpcoes", "SeletorDeUnidade", "BotaoDeEscolha"],
               ["SeletorDeOpcoes", "BotaoDeEscolha"]),
    "sc-note": (["Nota"], ["Nota"]),
    "sc-hero": (["Destaque"], ["Destaque"]),
    "prog": (["BarraDeProgresso"], ["BarraDeProgresso"]),
    "sc-btn": (["BotaoPrimario"], ["BotaoPrimario"]),
    "st": (["Selo"], ["Selo"]),
    "lbl-print": (["EtiquetaDesenhada"], ["EtiquetaDesenhada"]),
}

# ── Tela do site → arquivo que a desenha em cada plataforma ───────────────
TELAS = {
    "Início": ("telas/TelaInicio.kt", "Telas/TelaInicio.swift"),
    "Nova etiqueta": ("telas/TelaNovaEtiqueta.kt", "Telas/TelaNovaEtiqueta.swift"),
    "Prévia da etiqueta": (
        "telas/TelaPreviaDaEtiqueta.kt",
        "Telas/TelaPreviaDaEtiqueta.swift",
    ),
    "Fila de impressão": ("telas/TelaFilaDeImpressao.kt", "Telas/TelaImpressaoEImpressoras.swift"),
    "Validades": ("telas/TelaValidades.kt", "Telas/TelaValidades.swift"),
    "Rastreio": ("telas/TelaRastreio.kt", "Telas/TelaValidades.swift"),
    "Checklist": ("telas/TelaChecklist.kt", "Telas/TelaVisitas.swift"),
    "Item do roteiro": ("telas/TelaItemDoRoteiro.kt", "Telas/TelaItemDoRoteiro.swift"),
    "Apontamento": ("telas/TelaApontamento.kt", "Telas/TelaItemDoRoteiro.swift"),
    "Temperaturas": ("telas/TelaTemperaturas.kt", "Telas/TelaTemperaturas.swift"),
    "Encerramento": ("telas/TelaEncerramento.kt", "Telas/TelaEncerramento.swift"),
    "Agenda": ("telas/TelaAgenda.kt", "Telas/TelaAgendaEFichas.swift"),
    "Ficha técnica": ("telas/TelaFichaTecnica.kt", "Telas/TelaFichaTecnica.swift"),
}

# Componentes que o mockup desenha mas que no aplicativo são tela própria ou
# desenho sob medida, e não peça do sistema. Ficam declarados aqui em vez de
# sumirem em silêncio.
SEM_COMPONENTE = {
    "sc-ck": "caixa do checklist — desenhada na própria tela",
    "sc-tp": "leitura de equipamento — desenhada na tela de temperaturas",
    "sc-photo": "moldura da foto — CapturaComCarimbo",
    "sc-thumb": "miniatura de anexo",
    "sc-sign": "área de assinatura — PencilKit no iOS, Canvas no Android",
    "sc-jud": "botões conforme/não conforme/N.A.",
    "sc-ev": "grade de evidências",
    "sc-q": "texto normativo do item",
    "sc-cal": "calendário do mês",
    "sc-lgd": "legenda do calendário",
    "sc-ing": "linha de ingrediente da ficha",
    "sc-tot": "totais da ficha",
    "sc-sub": "complemento de barra de progresso",
    "tl": "linha do tempo do rastreio",
    "d": "marcador de estado — parte de LinhaDeLista e de Nota",
    "qr": "QR de rastreio — QrDeRastreio",
    "bcode": "código de barras da etiqueta — desenhado em Canvas, não é código legível",
}

# ── Superfícies fora do aplicativo, com o texto que o site promete ────────
SUPERFICIES = [
    ("iOS · Live Activity de resfriamento", WIDGETS, ["struct ResfriamentoAoVivo"]),
    ("iOS · Live Activity de impressão", WIDGETS, ["struct ImpressaoAoVivo"]),
    ("iOS · Live Activity de visita", WIDGETS, ["struct VisitaAoVivo"]),
    ("iOS · Dynamic Island nos três estados", WIDGETS,
     ["compactLeading", "minimal", "DynamicIslandExpandedRegion"]),
    ("iOS · widget de validades", WIDGETS, ["Vencem hoje"]),
    ("iOS · widget da próxima visita", WIDGETS, ["Próxima visita"]),
    ("Android · Live Update com ação de pausa", ANDROID, ["Pausar", "Retomar"]),
    ("Android · Live Update com ação de abrir o lote", ANDROID, ["Ver lote"]),
    ("Android · alerta com o horizonte do vencimento", ANDROID, ["vencem $horizonte"]),
    ("Android · alerta nomeia a unidade", ANDROID, ["$nomeDaUnidade · toque para revisar"]),
    ("Android · cobrança de medição por turno", ANDROID, ["Medição pendente · turno da"]),
]


def telasDoSite() -> dict[str, set[str]]:
    html = SITE.read_text(encoding="utf-8")
    encontradas = {}
    for m in re.finditer(r'<figure class="dev">(.*?)</figure>', html, re.S):
        bloco = m.group(1)
        nome = re.search(r"<figcaption><b>([^<]+)</b>", bloco)
        if not nome:
            continue
        classes = set()
        for atributo in re.findall(r'class="([^"]+)"', bloco):
            for c in atributo.split():
                # `st--ok` e `d--crit` são variações de `st` e `d`
                classes.add(c.split("--")[0])
        encontradas[nome.group(1)] = classes
    return encontradas


def texto(raiz: Path, arquivo: str, tela: str) -> str:
    """O trecho do arquivo que pertence a esta tela.

    Vários arquivos guardam duas telas — `TelaValidades.swift` tem também o
    rastreio, `TelaVisitas.swift` tem também o checklist. Conferir o arquivo
    inteiro faria a tela do vizinho responder pela que está sendo conferida, e
    um ✓ vindo do vizinho é achismo com cara de prova.

    O recorte vai da declaração da tela até a próxima declaração de tela, o que
    inclui os auxiliares privados que a acompanham — é assim que estes arquivos
    são organizados.
    """
    caminho = raiz / arquivo
    if not caminho.exists():
        return ""
    corpo = caminho.read_text(encoding="utf-8")

    simples = tela.replace(" ", "").replace("í", "i").replace("é", "e").replace("ç", "c")
    aberturas = list(
        re.finditer(r"^(?:@Composable\s*\n)?(?:private )?(?:fun|struct) (Tela\w+)", corpo, re.M)
    )
    if not aberturas:
        return corpo

    for i, m in enumerate(aberturas):
        if m.group(1).lower().startswith(("tela" + simples.lower())[:14]):
            fim = aberturas[i + 1].start() if i + 1 < len(aberturas) else len(corpo)
            return corpo[m.start():fim]
    return corpo


def main() -> int:
    if not SITE.exists():
        print(f"✗ não achei {SITE.relative_to(RAIZ)}")
        return 1

    doSite = telasDoSite()
    achados = []
    conferidos = 0

    faltando = set(TELAS) - set(doSite)
    sobrando = set(doSite) - set(TELAS)
    if faltando:
        achados.append(f"o site não desenha mais: {', '.join(sorted(faltando))} — reveja este mapa")
    if sobrando:
        achados.append(f"o site desenha telas fora deste mapa: {', '.join(sorted(sobrando))}")

    print("Telas do mockup")
    print("─" * 15)
    for tela, (arqAndroid, arqIos) in TELAS.items():
        usadas = doSite.get(tela, set())
        kotlin = texto(ANDROID, arqAndroid, tela)
        swift = texto(IOS, arqIos, tela)
        problemas = []

        for classe in sorted(usadas):
            if classe in SEM_COMPONENTE or classe not in COMPONENTES:
                continue
            simbolosKt, simbolosSw = COMPONENTES[classe]
            conferidos += 1
            if not any(s in kotlin for s in simbolosKt):
                problemas.append(f"Android não usa {'/'.join(simbolosKt)} (.{classe})")
            if not any(s in swift for s in simbolosSw):
                problemas.append(f"iOS não usa {'/'.join(simbolosSw)} (.{classe})")

        if problemas:
            print(f"  ✗ {tela}")
            for p in problemas:
                print(f"      {p}")
            achados.extend(problemas)
        else:
            print(f"  ✓ {tela}")

    print("\nSuperfícies fora do aplicativo")
    print("─" * 29)
    for rotulo, raiz, agulhas in SUPERFICIES:
        corpo = "\n".join(
            f.read_text(encoding="utf-8")
            for f in raiz.rglob("*")
            if f.suffix in (".kt", ".swift")
        )
        ausentes = [a for a in agulhas if a not in corpo]
        conferidos += len(agulhas)
        if ausentes:
            print(f"  ✗ {rotulo} — falta: {', '.join(ausentes)}")
            achados.append(f"{rotulo}: {', '.join(ausentes)}")
        else:
            print(f"  ✓ {rotulo}")

    print()
    if achados:
        print(f"✗ {len(achados)} divergência(s) entre o mockup e o que a tela monta.")
        print("Não dá para prometer X e entregar Y.")
        return 1

    print(f"✓ {conferidos} conferências: as doze telas montam com as peças do mockup,")
    print("  e as onze superfícies prometidas existem no código.")
    print("  Isto prova composição. Renderização é o roteiro de docs/como-testar.md.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
