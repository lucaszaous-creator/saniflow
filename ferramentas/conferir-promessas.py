#!/usr/bin/env python3
"""
O site promete; o aplicativo cumpre.

O site comercial é o contrato com quem assina. Cada módulo e cada tela anunciada
ali é uma promessa, e promessa não cumprida em produto de conformidade sanitária
não é decepção de funcionalidade — é a nutricionista descobrindo na frente do
fiscal que o dossiê que ela prometeu não existe.

Esta ferramenta lê as promessas do próprio `site/index.html` e confere cada uma
contra um artefato real do código. Não valida comportamento: valida que existe
alguém encarregado de cumprir a promessa, nos dois aplicativos. O resto é
responsabilidade dos testes.

O mapa abaixo é escrito à mão de propósito. Adivinhar a correspondência por
semelhança de nome daria falso verde no dia em que alguém renomeasse um arquivo.

    python3 ferramentas/conferir-promessas.py
"""
import html
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SITE = RAIZ / "site" / "index.html"

# Onde procurar. Um símbolo precisa existir nos dois aplicativos, ou no núcleo
# quando é regra compartilhada.
ANDROID = RAIZ / "android/app/src/main/kotlin"
# A árvore inteira do iOS: a Live Activity e a Dynamic Island moram na extensão
# de widget, que é código do aplicativo tanto quanto as telas.
IOS = RAIZ / "ios"
NUCLEO_KT = RAIZ / "core/src/main/kotlin"
NUCLEO_SW = RAIZ / "ios/SaniflowKit/Sources"


class Promessa:
    """Uma linha do site e quem responde por ela."""

    def __init__(self, rotulo, android=None, ios=None, nucleo=None, observacao=None):
        self.rotulo = rotulo
        self.android = android
        self.ios = ios
        self.nucleo = nucleo
        self.observacao = observacao

    def conferir(self):
        faltas = []
        if self.nucleo and not (existe(NUCLEO_KT, self.nucleo) and existe(NUCLEO_SW, self.nucleo)):
            faltas.append("núcleo")
        if self.android and not existe(ANDROID, self.android):
            faltas.append("Android")
        if self.ios and not existe(IOS, self.ios):
            faltas.append("iOS")
        return faltas


def existe(raiz: Path, agulha: str) -> bool:
    if not raiz.exists():
        return False
    for f in raiz.rglob("*"):
        if f.suffix in (".kt", ".swift") and agulha in f.read_text(encoding="utf-8"):
            return True
    return False


# ── Os nove módulos anunciados no site ────────────────────────────────────
MODULOS = [
    Promessa("R01 Etiquetagem", "TelaNovaEtiqueta", "TelaNovaEtiqueta", "RenderizadorZpl"),
    Promessa("R01 · impressão em lote", "TelaFilaDeImpressao", "TelaFilaDeImpressao"),
    Promessa("R01 · QR rastreável", "Qr.imagem", "Qr.imagem"),
    Promessa("R02 Validades", "TelaValidades", "TelaValidades", "SituacaoDeValidade"),
    Promessa("R02 · alerta escalonado", nucleo="DegrauDeAlerta"),
    Promessa("R02 · baixa com justificativa", nucleo="MotivoDeBaixa"),
    Promessa("R02 · relatório de perdas", "RelatorioDePerdas", "RelatorioDePerdas", "RelatorioDePerdas"),
    Promessa("R02 · bloqueio de lote vencido", nucleo="BloqueioDeLote"),
    Promessa("R03 Visitas técnicas", "TelaVisitas", "TelaVisitas", "RoteiroRdc216"),
    Promessa("R03 · foto com carimbo", "CapturaComCarimbo", "CapturaComCarimbo"),
    Promessa("R03 · assinatura na tela", "TelaEncerramento", "TelaEncerramento"),
    Promessa("R03 · score de conformidade", nucleo="ScoreDeConformidade"),
    Promessa("R03 · comparativo entre visitas", "PontoDeConformidade", "PontoDeConformidade", "PontoDeConformidade"),
    Promessa("R04 Temperaturas", "TelaTemperaturas", "TelaTemperaturas", "FaixaTemperatura"),
    Promessa("R04 · resfriamento", "TelaResfriamento", "TelaResfriamento", "AnaliseDeResfriamento"),
    Promessa("R04 · ação corretiva", nucleo="acaoCorretiva"),
    Promessa("R05 Documentos", "TelaDocumentos", "TelaDocumentos", "TipoDocumento"),
    Promessa("R05 · alerta de renovação", nucleo="SituacaoDoDocumento"),
    Promessa("R05 · dossiê exportável", "DossieDeInspecao", "DossieDeInspecao", "DossieDeInspecao"),
    Promessa("R06 Equipe e carteira", "TelaEquipe", "TelaEquipe", "Perfil"),
    Promessa("R06 · permissões por unidade", nucleo="Modulo"),
    Promessa("R07 Fichas técnicas", "TelaFichaTecnica", "TelaFichaTecnica", "FichaCalculada"),
    Promessa("R07 · custo por porção", nucleo="custoPorPorcao"),
    Promessa("R07 · folha de produção", "FolhaDeProducao", "FolhaDeProducao", "FolhaDeProducao"),
    Promessa("R08 Rotulagem nutricional", "TabelaNutricional", "TabelaNutricional", "TabelaNutricional"),
    Promessa("R08 · declaração frontal", nucleo="DeclaracaoFrontal"),
    Promessa("R08 · vertical e horizontal", "ModeloDeTabela", "ModeloDeTabela", "ModeloDeTabela"),
    Promessa("R09 Agenda e roteiro", "TelaAgenda", "TelaAgenda", "Compromisso"),
    Promessa("R09 · recorrência contratual", nucleo="Recorrencia"),
]

# ── As doze telas anunciadas ──────────────────────────────────────────────
TELAS = [
    Promessa("Início", "fun TelaInicio", "struct TelaInicio"),
    Promessa("Nova etiqueta", "fun TelaNovaEtiqueta", "struct TelaNovaEtiqueta"),
    Promessa("Fila de impressão", "fun TelaFilaDeImpressao", "struct TelaFilaDeImpressao"),
    Promessa("Validades", "fun TelaValidades", "struct TelaValidades"),
    Promessa("Rastreio", "fun TelaRastreio", "struct TelaRastreio"),
    Promessa("Checklist", "fun TelaChecklist", "struct TelaChecklist"),
    Promessa("Item do roteiro", "fun TelaItemDoRoteiro", "struct TelaItemDoRoteiro"),
    Promessa("Apontamento", "fun TelaApontamento", "struct TelaApontamento"),
    Promessa("Temperaturas", "fun TelaTemperaturas", "struct TelaTemperaturas"),
    Promessa("Encerramento", "fun TelaEncerramento", "struct TelaEncerramento"),
    Promessa("Agenda", "fun TelaAgenda", "struct TelaAgenda"),
    Promessa("Ficha técnica", "fun TelaFichaTecnica", "struct TelaFichaTecnica"),
]

# ── Superfícies fora do aplicativo ────────────────────────────────────────
FORA_DO_APP = [
    # `AtributosDeResfriamento` é Swift puro por natureza: ActivityKit não tem
    # equivalente no Android, então não é conferido contra o núcleo Kotlin.
    Promessa("iOS · Live Activity", ios="AtributosDeResfriamento"),
    Promessa("iOS · Dynamic Island", ios="DynamicIsland"),
    Promessa("iOS · widgets", ios="ResumoParaWidget"),
    Promessa("Android · Live Update", android="ProgressStyle"),
    Promessa("Android · alerta de vencimento", android="TrabalhoDeAlertas"),
]


# ── Os tetos dos planos ───────────────────────────────────────────────────
# "Até 10 unidades" é cláusula, não texto de vitrine: é o número que a fatura
# cobra e o número que o aplicativo recusa. Mexer num dos dois lados sozinho é
# vender uma unidade que a tela não deixa cadastrar, ou o contrário.
PLANO_KT = "core/src/main/kotlin/br/com/saniflow/core/acesso/Plano.kt"
PLANO_SW = "ios/SaniflowKit/Sources/SaniflowKit/Acesso/Plano.swift"

# `ESSENCIAL("Essencial", maximoDeUnidades = 10, maximoDeProfissionais = 1)`
TETO_KT = re.compile(
    r'\("([^"]+)",\s*maximoDeUnidades\s*=\s*(\d+|null),\s*maximoDeProfissionais\s*=\s*(\d+|null)\)'
)
# `(rotulo: "Essencial", maximoDeUnidades: 10, maximoDeProfissionais: 1)`
TETO_SW = re.compile(
    r'\(rotulo:\s*"([^"]+)",\s*maximoDeUnidades:\s*(\d+|nil),\s*maximoDeProfissionais:\s*(\d+|nil)\)'
)

# `Até 10 unidades`, `1 profissional`, `Unidades ilimitadas`.
def _teto_do_item(itens: list[str], radical: str):
    numero = re.compile(rf"^(?:até\s+)?(\d+)\s+{radical}\w*$", re.I)
    aberto = re.compile(rf"^{radical}\w*\s+ilimitad", re.I)
    for item in itens:
        limpo = item.strip()
        if aberto.match(limpo):
            return None
        achou = numero.match(limpo)
        if achou:
            return int(achou.group(1))
    return "ausente"


def tetos_do_site() -> dict:
    texto = SITE.read_text(encoding="utf-8")
    planos = {}
    for cartao in re.findall(r'<article class="plan.*?</article>', texto, re.S):
        nome = re.search(r"<h3>([^<]+)</h3>", cartao)
        if not nome:
            continue
        itens = [html.unescape(i) for i in re.findall(r"<li>([^<]*)</li>", cartao)]
        planos[nome.group(1).strip()] = (
            _teto_do_item(itens, "unidade"),
            _teto_do_item(itens, "profissiona"),
        )
    return planos


def tetos_do_codigo(caminho: str, padrao: re.Pattern, nulo: str) -> dict:
    arquivo = RAIZ / caminho
    if not arquivo.exists():
        return {}
    def numero(bruto):
        return None if bruto == nulo else int(bruto)
    return {
        rotulo: (numero(unidades), numero(profissionais))
        for rotulo, unidades, profissionais in padrao.findall(arquivo.read_text(encoding="utf-8"))
    }


def conferir_planos() -> int:
    titulo = "Os tetos dos planos"
    print(f"\n{titulo}")
    print("─" * len(titulo))

    no_site = tetos_do_site()
    if not no_site:
        print("  ✗ não achei nenhum cartão de plano no site. Reveja este mapa.")
        return 1

    fontes = {
        "núcleo Kotlin": tetos_do_codigo(PLANO_KT, TETO_KT, "null"),
        "núcleo Swift": tetos_do_codigo(PLANO_SW, TETO_SW, "nil"),
    }

    pendentes = 0
    for onde, declarados in fontes.items():
        if not declarados:
            print(f"  ✗ {onde}: nenhum teto declarado onde deveria haver três.")
            pendentes += 1
            continue
        for plano, (unidades, profissionais) in sorted(no_site.items()):
            if plano not in declarados:
                print(f"  ✗ {onde}: o site vende o plano «{plano}» e o código não o conhece.")
                pendentes += 1
            elif declarados[plano] != (unidades, profissionais):
                print(
                    f"  ✗ {onde} · {plano}: site diz "
                    f"{_legivel(unidades)} e {_legivel(profissionais)}, "
                    f"código diz {_legivel(declarados[plano][0])} e "
                    f"{_legivel(declarados[plano][1])}."
                )
                pendentes += 1
            else:
                print(f"  ✓ {onde} · {plano}")
    return pendentes


def _legivel(valor) -> str:
    if valor is None:
        return "ilimitado"
    return str(valor)


def promessas_do_site() -> set[str]:
    """Rótulos dos módulos que o site realmente anuncia."""
    texto = SITE.read_text(encoding="utf-8")
    bruto = html.unescape(re.sub(r"<[^>]+>", "\n", texto))
    return {l.strip() for l in bruto.split("\n") if l.strip()}


def conferir(titulo: str, itens: list[Promessa]) -> int:
    print(f"\n{titulo}")
    print("─" * len(titulo))
    pendentes = 0
    for p in itens:
        faltas = p.conferir()
        if faltas:
            pendentes += 1
            onde = ", ".join(faltas)
            print(f"  ✗ {p.rotulo}  — falta em: {onde}")
            if p.observacao:
                print(f"      {p.observacao}")
        else:
            print(f"  ✓ {p.rotulo}")
    return pendentes


def main() -> int:
    if not SITE.exists():
        print(f"✗ site não encontrado em {SITE.relative_to(RAIZ)}")
        return 1

    faladas = promessas_do_site()
    for marca in ("Seis registros que se alimentam entre si", "Doze telas que cobrem o turno inteiro"):
        if marca not in faladas:
            print(f"✗ o site mudou: não achei a seção «{marca}». Reveja este mapa.")
            return 1

    pendentes = 0
    pendentes += conferir("Módulos anunciados (R01–R09)", MODULOS)
    pendentes += conferir("As doze telas", TELAS)
    pendentes += conferir("Fora do aplicativo", FORA_DO_APP)
    # Contado à parte: teto divergente não é promessa sem quem a cumpra, é
    # número que não bate entre a fatura e a tela.
    divergencias = conferir_planos()

    total = len(MODULOS) + len(TELAS) + len(FORA_DO_APP)
    print()
    if pendentes:
        print(f"{pendentes} de {total} promessas do site ainda sem quem as cumpra.")
    if divergencias:
        print(f"{divergencias} teto(s) de plano diferentes entre o site e o código.")
    if pendentes or divergencias:
        print("O site é o contrato com quem assina. Ver a seção Estado atual do README.")
        return 1

    print(f"As {total} promessas do site têm quem as cumpra nos dois aplicativos.")
    print("Os tetos dos três planos são os mesmos no site e nos dois núcleos.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
