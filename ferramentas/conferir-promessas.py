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


# ── Os módulos anunciados no site ─────────────────────────────────────────
MODULOS = [
    Promessa("R01 Produção e lotes", "TelaNovoLote", "TelaNovoLote", "RegraDeValidade"),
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
    # O módulo em destaque da landing (05/11/2026): cada linha do cartão de Etiquetas.
    Promessa("Etiquetas · do registro de produção, muitas de uma vez", "fun TelaEtiquetar", "struct TelaEtiquetar", "RegraDeValidade"),
    Promessa("Etiquetas · QR code com o rastreio do lote", "fun TelaRastreio", "struct TelaRastreio", "urlDoQr"),
    Promessa("Etiquetas · térmica por Bluetooth", "class CanalBluetooth", "final class ImpressoraBluetooth"),
    Promessa("Etiquetas · térmica por Wi-Fi", "class CanalDeRede", "final class ImpressoraDeRede"),
    Promessa("Etiquetas · PDF e AirPrint", "compartilharPdfDeEtiquetas", "UIPrintInteractionController"),
    Promessa("Etiquetas · reimpressão com motivo", nucleo="MotivoDeReimpressao"),
]

# ── As doze telas anunciadas ──────────────────────────────────────────────
TELAS = [
    Promessa("Início", "fun TelaInicio", "struct TelaInicio"),
    Promessa("Novo lote", "fun TelaNovoLote", "struct TelaNovoLote"),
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
    for marca in ("Visitas e check-ins", "Fichas técnicas e produção", "A etiqueta sai do registro da produção"):
        if marca not in faladas:
            print(f"✗ o site mudou: não achei a seção «{marca}». Reveja este mapa.")
            return 1

    pendentes = 0
    pendentes += conferir("Módulos anunciados (R01–R09)", MODULOS)
    pendentes += conferir("Telas operacionais", TELAS)
    pendentes += conferir("Fora do aplicativo", FORA_DO_APP)

    total = len(MODULOS) + len(TELAS) + len(FORA_DO_APP)
    print()
    if pendentes:
        print(f"{pendentes} de {total} promessas do site ainda sem quem as cumpra.")
        print("O site é o contrato com quem assina. Ver a seção Estado atual do README.")
        return 1

    print(f"As {total} promessas do site têm quem as cumpra nos dois aplicativos.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
