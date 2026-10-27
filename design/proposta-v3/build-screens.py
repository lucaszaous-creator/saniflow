#!/usr/bin/env python3
"""Gera as telas iOS e Android (markup), monta app.html e injeta no landing.html."""
import re, html
ios_css = open('ios.css').read(); m3_css = open('m3.css').read(); dev_css = open('devices.css').read()

SB_IOS = ('<div class="sb"><span>{t}</span><span class="r">'
  '<svg viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx=".6" fill="#111"/><rect x="5" y="5.5" width="3" height="6.5" rx=".6" fill="#111"/><rect x="10" y="3" width="3" height="9" rx=".6" fill="#111"/><rect x="15" y="0" width="3" height="12" rx=".6" fill="#111"/></svg>'
  '<svg viewBox="0 0 16 12"><path d="M8 11.2 4.2 7.4a5.4 5.4 0 0 1 7.6 0z" fill="#111"/><path d="M1.6 4.8A9 9 0 0 1 14.4 4.8l-1.3 1.3a7.2 7.2 0 0 0-10.2 0z" fill="#111"/></svg>'
  '<svg viewBox="0 0 27 12"><rect x=".5" y=".5" width="22" height="11" rx="3" fill="none" stroke="#111" stroke-opacity=".35"/><rect x="2" y="2" width="19" height="8" rx="1.8" fill="#111"/><path d="M24.5 4v4a2 2 0 0 0 0-4z" fill="#111" fill-opacity=".35"/></svg></span></div>')
SB_AND = ('<div class="sb"><span>{t}</span><span class="r">'
  '<svg viewBox="0 0 16 12"><path d="M8 11.2 1.6 4.8A9 9 0 0 1 14.4 4.8z" fill="#1B1B1F"/></svg>'
  '<svg viewBox="0 0 14 12"><path d="M0 12 12 0v12z" fill="#1B1B1F"/></svg>'
  '<svg viewBox="0 0 10 16"><rect x="3" y="0" width="4" height="2" rx=".5" fill="#1B1B1F"/><rect x="0" y="2" width="10" height="14" rx="1.5" fill="#1B1B1F"/></svg></span></div>')
I = {
 'grid':'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/></svg>',
 'temp':'<svg viewBox="0 0 24 24"><path d="M14 4v10.5a4 4 0 1 1-4 0V4a2 2 0 1 1 4 0z"/></svg>',
 'box':'<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5h8v2"/></svg>',
 'check':'<svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
 'bell':'<svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/></svg>',
 'back':'<svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>',
 'plus':'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
 'alert':'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>',
}
TAB_IOS = f'<div class="tab"><div class="on"><i>{I["grid"]}</i>Painel</div><div><i>{I["temp"]}</i>Temperaturas</div><div><i>{I["box"]}</i>Lotes</div><div><i>{I["check"]}</i>Visitas</div></div>'
NAV_AND = f'<div class="nav"><div class="on"><i>{I["grid"]}</i>Painel</div><div><i>{I["temp"]}</i>Temperaturas</div><div><i>{I["box"]}</i>Lotes</div><div><i>{I["check"]}</i>Visitas</div></div>'

def iphone(inner, label, time):
    return f'<div class="ios" aria-label="{label}"><div class="scr"><div class="di"></div>{SB_IOS.format(t=time)}{inner}<div class="home"></div></div></div>'
def pixel(inner, label, time):
    return f'<div class="pixel" aria-label="{label}"><div class="scr m3"><div class="cam"></div>{SB_AND.format(t=time)}{inner}<div class="gest"></div></div></div>'

PEND_IOS = f'''
    <div class="gh">Pendências<span>Ver todas</span></div>
    <div class="grp">
      <div class="cell"><i class="dot c"></i><div class="tx"><b>Geladeira 2</b><span>Fora da faixa 0 a 5 °C · 25 min</span></div><span class="val c">7,8 °C</span><span class="chev">›</span></div>
      <div class="cell"><i class="dot w"></i><div class="tx"><b>Feijão cozido · L-2510-03</b><span>Base: fim da cocção</span></div><span class="val w">amanhã</span><span class="chev">›</span></div>
      <div class="cell"><i class="dot w"></i><div class="tx"><b>Visita · Escola 14</b><span>Bloco 7 · manipuladores</span></div><span class="val w">3 itens</span><span class="chev">›</span></div>
    </div>
    <div class="gh">Turno da manhã<span>6 de 6</span></div>
    <div class="grp">
      <div class="cell"><i class="dot o"></i><div class="tx"><b>Leituras do turno</b><span>Ana · 06:02 a 06:14</span></div><span class="val g">feito</span></div>
      <div class="cell"><i class="dot o"></i><div class="tx"><b>Lotes etiquetados</b><span>Bruna · 07:30</span></div><span class="val g">2</span></div>
    </div>'''
ios_painel = iphone(f'''
  <div class="hd"><div class="av">AL</div><div class="t"><b>Bom dia, Ana</b><span>Cozinha Central · ter, 27 out</span></div><div class="ic">{I["bell"]}<i></i></div></div>
  <div class="sum"><span>Pendências abertas hoje</span><b>3<small>2 críticas · 1 atenção</small></b><div class="chips"><span class="pill c">Geladeira 2 · 7,8 °C</span><span class="pill w">lote vence amanhã</span></div></div>
  <div class="sync"><i></i>2 registros aguardando sinal</div>
  <div class="scroll">{PEND_IOS}<div class="btn">Registrar temperatura</div></div>{TAB_IOS}''', 'iOS · Painel do dia', '9:41')
ios_temp = iphone(f'''
  <div class="nav"><span>Cancelar</span><b>Nova leitura</b><span style="opacity:.35">Salvar</span></div>
  <div class="gh" style="padding-top:10px">Equipamento</div>
  <div class="grp"><div class="cell"><i class="dot g"></i><div class="tx"><b>Geladeira 2</b><span>Faixa 0 a 5 °C · última 3,8 °C</span></div><span class="chev">›</span></div></div>
  <div class="seg"><span>Manhã</span><span class="on">Tarde</span><span>Noite</span></div>
  <div class="disp"><b>7,8<small>°C</small></b><span class="pill c">fora da faixa</span></div>
  <div class="pad"><div>1</div><div>2</div><div>3</div><div>4</div><div>5</div><div>6</div><div>7</div><div>8</div><div>9</div><div class="alt">−</div><div>0</div><div class="alt">,</div></div>
  <div class="btn c">Salvar e abrir pendência</div>''', 'iOS · Nova leitura', '14:10')
ios_visita = iphone(f'''
  <div class="nav"><span>‹ Visitas</span><b>Escola 14</b><span>Encerrar</span></div>
  <div class="prog"><div class="l"><span>Roteiro RDC 216 · 48 itens</span><b>45 / 48</b></div><div class="bar"><i style="width:94%"></i></div></div>
  <div class="scroll">
    <div class="gh">Bloco 7 · Manipuladores<span>3 de 5</span></div>
    <div class="q"><p><small>7.3</small>Manipuladores usam uniforme limpo, completo e exclusivo da área?</p><div class="opts"><div class="c on">Conforme</div><div class="nc">Não conf.</div><div>N/A</div></div></div>
    <div class="q"><p><small>7.4</small>Lixeiras com tampa acionada sem contato manual?</p><div class="opts"><div class="c">Conforme</div><div class="nc on">Não conf.</div><div>N/A</div></div><div class="ph"><div class="has"></div><div>{I["plus"]}</div><span>1 foto · obrigatória na NC<br>Responsável: a definir</span></div></div>
    <div class="q"><p><small>7.5</small>Há lavatório exclusivo para as mãos na área de manipulação?</p><div class="opts"><div class="c">Conforme</div><div class="nc">Não conf.</div><div>N/A</div></div><div class="warn">{I["alert"]}Sem resposta. A visita não encerra assim.</div></div>
  </div>''', 'iOS · Visita técnica', '9:15')

PEND_AND = f'''
    <div class="lbl"><span>Pendências</span><span>Ver todas</span></div>
    <div class="card">
      <div class="li"><i class="dot c"></i><div class="tx"><b>Geladeira 2</b><span>Fora da faixa 0 a 5 °C · 25 min</span></div><span class="tr c">7,8 °C</span></div>
      <div class="li"><i class="dot w"></i><div class="tx"><b>Feijão cozido · L-2510-03</b><span>Base: fim da cocção</span></div><span class="tr w">amanhã</span></div>
      <div class="li"><i class="dot w"></i><div class="tx"><b>Visita · Escola 14</b><span>Bloco 7 · manipuladores</span></div><span class="tr w">3 itens</span></div>
    </div>
    <div class="lbl"><span>Turno da manhã</span><span>6 de 6</span></div>
    <div class="card">
      <div class="li"><i class="dot o"></i><div class="tx"><b>Leituras do turno</b><span>Ana · 06:02 a 06:14</span></div></div>
      <div class="li"><i class="dot o"></i><div class="tx"><b>Lotes etiquetados</b><span>Bruna · 07:30</span></div></div>
    </div>'''
and_painel = pixel(f'''
  <div class="hd"><div class="av">AL</div><div class="t"><b>Bom dia, Ana</b><span>Cozinha Central · ter, 27 out</span></div><div class="ic">{I["bell"]}</div></div>
  <div class="sum"><span>Pendências abertas hoje</span><b>3<small>2 críticas · 1 atenção</small></b><div class="chips"><span class="chip c">Geladeira 2 · 7,8 °C</span><span class="chip w">lote vence amanhã</span></div></div>
  <div class="sync"><i></i>2 registros aguardando sinal</div>
  <div class="scroll">{PEND_AND}</div>
  <div class="fab">{I["plus"]}Registrar temperatura</div>{NAV_AND}''', 'Android · Painel do dia', '9:41')
and_temp = pixel(f'''
  <div class="bar"><div class="ic">{I["back"]}</div><h2>Nova leitura</h2><span class="act" style="opacity:.4">Salvar</span></div>
  <div class="field"><small>Equipamento</small><div><b>Geladeira 2</b><span>Faixa 0 a 5 °C · última 3,8 °C às 06:02</span></div><svg width="20" height="20" viewBox="0 0 24 24" style="stroke:#5E6472;fill:none;stroke-width:2"><path d="M6 9l6 6 6-6"/></svg></div>
  <div class="segs"><span>Manhã</span><span class="on">Tarde</span><span>Noite</span></div>
  <div class="disp"><b>7,8<small>°C</small></b><span class="chip c">Fora da faixa</span></div>
  <div class="pad"><div>1</div><div>2</div><div>3</div><div>4</div><div>5</div><div>6</div><div>7</div><div>8</div><div>9</div><div class="alt">−</div><div>0</div><div class="alt">,</div></div>
  <div class="btnf">Salvar e abrir pendência</div>''', 'Android · Nova leitura', '14:10')
and_visita = pixel(f'''
  <div class="bar"><div class="ic">{I["back"]}</div><h2>Escola 14</h2><span class="act">Encerrar</span></div>
  <div class="prog"><div class="l"><span>Roteiro RDC 216 · 48 itens</span><b>45 / 48</b></div><div class="t"><i></i></div></div>
  <div class="scroll">
    <div class="lbl"><span>Bloco 7 · Manipuladores</span><span>3 de 5</span></div>
    <div class="q"><p><small>7.3</small>Manipuladores usam uniforme limpo, completo e exclusivo da área?</p><div class="segs"><span class="c on">Conforme</span><span class="nc">Não conf.</span><span>N/A</span></div></div>
    <div class="q"><p><small>7.4</small>Lixeiras com tampa acionada sem contato manual?</p><div class="segs"><span class="c">Conforme</span><span class="nc on">Não conf.</span><span>N/A</span></div><div class="ph"><div class="has"></div><div>{I["plus"]}</div><span>1 foto · obrigatória na NC<br>Responsável: a definir</span></div></div>
    <div class="q"><p><small>7.5</small>Há lavatório exclusivo para as mãos na área de manipulação?</p><div class="segs"><span class="c">Conforme</span><span class="nc">Não conf.</span><span>N/A</span></div><div class="warn">{I["alert"]}Sem resposta. A visita não encerra assim.</div></div>
  </div>''', 'Android · Visita técnica', '9:15')

FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&family=Figtree:wght@400;500;600&family=Roboto:wght@300;400;500&display=swap">'
app = f'''<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Bopra · App · iOS e Android</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
{FONTS}
<style>
:root{{--bg:#F6F5F0;--fg:#0B1324;--mute:#55607A;--line:#E3E4EA;--brand:#1D4ED8;--display:"Bricolage Grotesque","Helvetica Neue",Arial,sans-serif;--body:"Figtree",system-ui,sans-serif}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 var(--body);-webkit-font-smoothing:antialiased}}
.wrap{{max-width:1200px;margin:0 auto;padding:40px max(20px,env(safe-area-inset-left,0px)) 64px}}
h1{{margin:0;font:700 30px/1.1 var(--display);letter-spacing:-.03em}}
h2{{margin:56px 0 0;font:700 22px/1.2 var(--display);letter-spacing:-.02em;display:flex;align-items:baseline;gap:12px}}
h2 small{{font:400 14px var(--body);color:var(--mute)}}
.wrap>p{{margin:8px 0 0;color:var(--mute);max-width:70ch}}
.row3{{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:32px;align-items:start;justify-items:center;margin-top:28px}}
figure{{margin:0;display:flex;flex-direction:column;align-items:center;gap:18px}}
figcaption{{text-align:center;color:var(--mute);font-size:13.5px;max-width:34ch}}
figcaption b{{display:block;color:var(--fg);font-weight:600;font-size:15px;margin-bottom:2px;font-family:var(--display)}}
{dev_css}
{ios_css}
{m3_css}
@media (max-width:1100px){{.row3{{grid-template-columns:1fr}}}}
</style>
</head>
<body><div class="wrap">
  <h1>App · as três telas que decidem o produto</h1>
  <p>Cada plataforma na própria língua, com a leveza de um app de verdade: tela clara, texto pequeno, cor só em números e selos. Alvos de 48 a 56 pt, estado nunca só por cor, funciona sem sinal. Dados de exemplo.</p>
  <h2>iOS <small>iPhone 15 Pro · SwiftUI</small></h2>
  <div class="row3">
    <figure>{ios_painel}<figcaption><b>Painel do dia</b>Resumo em um número, pendências logo abaixo e barra de abas flutuante.</figcaption></figure>
    <figure>{ios_temp}<figcaption><b>Nova leitura</b>Número grande e leve, teclado com toque de 48 pt; fora da faixa, o botão já avisa que abre pendência.</figcaption></figure>
    <figure>{ios_visita}<figcaption><b>Visita RDC 216</b>Três opções suaves por item. A não conformidade exige foto; o encerramento só destrava sem lacuna.</figcaption></figure>
  </div>
  <h2>Android <small>Pixel 9 · Jetpack Compose · Material 3</small></h2>
  <div class="row3">
    <figure>{and_painel}<figcaption><b>Painel do dia</b>Mesma hierarquia, com FAB estendido e barra de navegação com indicador.</figcaption></figure>
    <figure>{and_temp}<figcaption><b>Nova leitura</b>Campo outlined, botões segmentados de turno e teclado tonal.</figcaption></figure>
    <figure>{and_visita}<figcaption><b>Visita RDC 216</b>Progresso no topo e segmentados por item.</figcaption></figure>
  </div>
</div></body>
</html>
'''
open('app.html', 'w').write(app)

# ---- landing: injeta CSS novo e o hero
s = open('landing.html').read()
s = re.sub(r'<link rel="stylesheet" href="https://fonts.googleapis.com/[^"]+">', FONTS, s, count=1)
s = re.sub(r'/\* (Molduras de aparelho|Aparelhos: moldura fina)[^\n]*\n.*?\n\.stage \.ios\{animation:rise \.9s var\(--ease\) both\}\n', dev_css + '\n' + ios_css + '\n.stage .ios{animation:rise .9s var(--ease) both}\n', s, flags=re.S)
s = re.sub(r'<div class="ios" aria-label="App da Bopra · Painel do dia">.*?</div></div>\n    <div class="chip c1">', ios_painel + '\n    <div class="chip c1">', s, flags=re.S)
# avisos: remove regras antigas de moldura (.iph/.and) que conflitam com devices.css
s = re.sub(r'\.iph\{position:relative;width:302px.*?\n', '', s)
s = re.sub(r'\.iph::before,\.iph::after\{content:"";position:absolute;width:3px.*?\n', '', s)
s = s.replace('.iph .scr{position:relative;height:100%;border:11px solid #060607;border-radius:54px;overflow:hidden;color:#fff;', '.iph .scr{color:#fff;')
s = re.sub(r'\.iph \.di\{position:absolute;left:50%;top:11px;translate:-50%;height:35px;width:168px;', '.iph .di{width:150px;', s)
s = re.sub(r'\.and\{position:relative;width:300px;height:664px.*?\n', '', s)
s = re.sub(r'\.and::before,\.and::after\{content:"";position:absolute;right:-3px.*?\n', '', s)
s = s.replace('.and .scr{height:100%;border:9px solid #050506;border-radius:39px;overflow:hidden;background:#0B1324;color:#fff;display:flex;flex-direction:column;position:relative;font-family:Roboto,system-ui,sans-serif}', '.and .scr{background:#0B1324;color:#fff}')
s = re.sub(r'\.and \.hole\{position:absolute;left:50%;top:13px.*?\n', '', s)
s = s.replace('.devs{display:grid;grid-template-columns:minmax(0,1fr) 302px 300px;', '.devs{display:grid;grid-template-columns:minmax(0,1fr) 282px 280px;')
s = s.replace('.iph .clock{margin-top:62px;text-align:center}', '.iph .clock{margin-top:56px;text-align:center}')
s = s.replace('.iph .clock b{display:block;font:500 74px/1 var(--display);letter-spacing:-.045em}', '.iph .clock b{display:block;font:500 68px/1 var(--display);letter-spacing:-.045em}')
s = s.replace('.la{margin:40px 10px 0;', '.la{margin:30px 10px 0;')
s = s.replace('.iph .sb{display:flex;justify-content:space-between;padding:14px 22px 0;font:600 15px -apple-system,"SF Pro Text",Inter,system-ui,sans-serif}', '.iph .sb{display:flex;justify-content:space-between;padding:12px 20px 0;font:600 13px -apple-system,"SF Pro Text",Inter,system-ui,sans-serif}')
s = s.replace('.iph .di img{width:24px;height:24px;object-fit:contain}', '.iph .di img{width:20px;height:20px;object-fit:contain}')
s = s.replace('.iph .di{width:150px;', '.iph .di{width:150px;height:28px;padding:0 6px 0 5px;font:600 12px var(--mono);display:flex;align-items:center;justify-content:space-between;')
s = s.replace('.and .sb{display:flex;justify-content:space-between;align-items:center;padding:12px 18px 0;font:500 14px Roboto,system-ui,sans-serif}', '.and .sb{display:flex;justify-content:space-between;align-items:center;padding:10px 16px 0;font:500 12.5px Roboto,system-ui,sans-serif}')
s = s.replace('.and .shade{margin:22px 10px 0;', '.and .shade{margin:18px 8px 0;')
s = s.replace('.and .qs span{height:44px;', '.and .qs span{height:40px;')
s = s.replace('<div class="and" aria-label="Android com Live Update da Bopra"><div class="scr">\n      <div class="hole"></div>', '<div class="and" aria-label="Android com Live Update da Bopra"><div class="scr">\n      <div class="hole"></div><div class="gest"></div>')
open('landing.html', 'w').write(s)
print('ok', s.count('class="ios"'), s.count('Molduras de aparelho'))
