#!/usr/bin/env python3
"""Gera site/guias/*.html (português) e site/es/guias/*.html (espanhol).
O FAQ visível e o JSON-LD saem da mesma lista, por isso edite o conteúdo aqui
e rode `python3 ferramentas/gerar-guias.py`.

Autoria: defina BOPRA_AUTOR (nome real de quem assina os guias) no ambiente
ao gerar. Sem a variável, os guias saem assinados pela "Equipe Bopra"
(Organization). Nunca invente nome, credencial ou registro profissional."""
import html, json, os, re
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / 'site'
BASE = 'https://bopra.example/'
PUBLISHED = '2026-10-26'   # primeira publicação dos guias em português
DATE = '2026-10-27'        # última revisão do conteúdo (dateModified)
DATE_BR = '27/10/2026'
e = html.escape

# Autor único dos guias. O nome vem do ambiente; o papel é curto e verdadeiro.
AUTOR = {
    'nome': os.environ.get('BOPRA_AUTOR', '').strip(),
    'papel': {'pt': 'fundador do Bopra', 'es': 'fundador de Bopra'},
    'equipe': {'pt': 'Equipe Bopra', 'es': 'Equipo Bopra'},
}

PUBLISHER = {'@type': 'Organization', 'name': 'Bopra', 'url': BASE,
             'logo': {'@type': 'ImageObject', 'url': BASE + 'brand/bopra-app-icon.png'}}


def author_jsonld(lang):
    if AUTOR['nome']:
        return {'@type': 'Person', 'name': AUTOR['nome'], 'jobTitle': AUTOR['papel'][lang],
                'worksFor': {'@type': 'Organization', 'name': 'Bopra', 'url': BASE}}
    return {'@type': 'Organization', 'name': 'Bopra', 'url': BASE}


def byline(lang):
    if AUTOR['nome']:
        return 'Por ' + AUTOR['nome'] + ', ' + AUTOR['papel'][lang]
    return AUTOR['equipe'][lang]


S216 = ('RDC nº 216/2004 (Anvisa) — Regulamento Técnico de Boas Práticas para Serviços de Alimentação, texto publicado na Biblioteca Virtual em Saúde do Ministério da Saúde',
        'https://bvsms.saude.gov.br/bvs/saudelegis/anvisa/2004/res0216_15_09_2004.html')
S275 = ('RDC nº 275/2002 (Anvisa) — Procedimentos Operacionais Padronizados e Lista de Verificação das Boas Práticas de Fabricação, texto publicado na Biblioteca Virtual em Saúde do Ministério da Saúde',
        'https://bvsms.saude.gov.br/bvs/saudelegis/anvisa/2002/rdc0275_21_10_2002.html')
SANV = ('Anvisa — Alimentos (gov.br): legislação e orientações vigentes', 'https://www.gov.br/anvisa/pt-br/assuntos/alimentos')
SCVS = ('Centro de Vigilância Sanitária do Estado de São Paulo — Portaria CVS 5/2013 (Regulamento Técnico de Boas Práticas para estabelecimentos comerciais de alimentos e serviços de alimentação), na seção de legislação do CVS',
        'https://cvs.saude.sp.gov.br/')

# Fontes oficiais dos guias em espanhol (conferidas em 27/10/2026).
CODEX = ('Codex Alimentarius (FAO/OMS) — CXC 1-1969, Principios generales de higiene de los alimentos (revisado en 2020 y 2022). Buscar «CXC 1-1969» en el sitio oficial del Codex',
         'https://codex.fao.org/')
NOM251 = ('México — NOM-251-SSA1-2009, Prácticas de higiene para el proceso de alimentos, bebidas o suplementos alimenticios (Diario Oficial de la Federación, 01/03/2010)',
          'https://sidof.segob.gob.mx/notas/5133449')
R2674 = ('Colombia — Resolución 2674 de 2013 del Ministerio de Salud y Protección Social (requisitos sanitarios para quienes fabrican, preparan, almacenan y comercializan alimentos)',
         'https://www.minsalud.gov.co/sites/rid/Lists/BibliotecaDigital/RIDE/DE/DIJ/resolucion-2674-de-2013.pdf')
CAA2 = ('Argentina — Código Alimentario Argentino, Capítulo II: Condiciones generales de las fábricas y comercios de alimentos (arts. 12 a 154), texto actualizado publicado por ANMAT',
        'https://www.argentina.gob.ar/sites/default/files/capitulo_ii_establecactualiz_2025-04.pdf')
CAA5 = ('Argentina — Código Alimentario Argentino, Capítulo V: Normas para la rotulación y publicidad de los alimentos (arts. 220 a 246)',
        'https://www.argentina.gob.ar/sites/default/files/capitulo_v_rotulacion_actualiz_2025-06.pdf')
SCAA = ('ANMAT — Código Alimentario Argentino: índice oficial de capítulos', 'https://www.argentina.gob.ar/anmat/codigoalimentario')

GUIDES = []

GUIDES.append(dict(
    slug='controle-de-validade-alimentos-manipulados',
    lang='pt', pair='control-de-vencimientos-alimentos-preparados',
    title='Controle de validade de alimentos manipulados | Bopra',
    desc='Como controlar a validade de alimentos manipulados: o que diz a RDC 216/2004, passo a passo, tabela de registros, erros comuns e PVPS.',
    h1='Como fazer o controle de validade de alimentos manipulados',
    eyebrow='Validades e lotes',
    lede='Um roteiro prático para identificar preparações e ingredientes abertos, definir prazos e registrar descartes com segurança.',
    card='Identificação, prazos, PVPS e registro de descarte de preparações e ingredientes fracionados.',
    answer='Identifique cada preparação ou ingrediente fracionado com nome, data de preparo e prazo de validade, defina os prazos com base na legislação e em critérios validados pelo responsável técnico, organize o estoque pela regra PVPS e registre o descarte de itens vencidos com motivo e responsável. Revise o controle diariamente.',
    body='''
<h2>O que a norma diz</h2>
<p>A <strong>RDC nº 216/2004</strong> da Anvisa estabelece as boas práticas para serviços de alimentação, como restaurantes, cozinhas industriais, cantinas, padarias e serviços de bufê. Sobre validade, dois pontos da norma orientam a rotina:</p>
<ul>
<li><strong>Ingredientes não utilizados em sua totalidade</strong> devem ser acondicionados e identificados com, no mínimo, a designação do produto, a data de fracionamento e o prazo de validade após a abertura ou retirada da embalagem original.</li>
<li><strong>Alimentos preparados</strong> mantidos na área de armazenamento ou aguardando transporte devem estar identificados e protegidos, com, no mínimo, a designação do produto, a data de preparo e o prazo de validade.</li>
</ul>
<p>A mesma resolução prevê que o alimento preparado conservado sob refrigeração a 4 °C ou menos tenha prazo máximo de consumo de 5 dias, com redução desse prazo quando a temperatura estiver entre 4 °C e 5 °C. Normas estaduais e municipais — como a Portaria CVS 5/2013, no estado de São Paulo — podem trazer critérios mais detalhados ou restritivos. Nesses casos, prevalece a regra local aplicável e os critérios validados pelo responsável técnico da unidade.</p>

<h2>Passo a passo para organizar o controle</h2>
<ol>
<li><strong>Mapeie o que precisa de controle:</strong> matérias-primas, ingredientes abertos ou fracionados, pré-preparos e preparações prontas.</li>
<li><strong>Defina os prazos por tipo de item</strong> e registre-os no Manual de Boas Práticas, respeitando o rótulo do fabricante, a legislação e a validação do responsável técnico.</li>
<li><strong>Identifique no momento do preparo ou da abertura</strong>, nunca depois. Quem prepara, identifica.</li>
<li><strong>Armazene pela regra PVPS</strong> (primeiro que vence, primeiro que sai), com os itens de prazo mais curto à frente.</li>
<li><strong>Confira diariamente</strong> câmaras, geladeiras e estoque seco, separando o que vence no dia.</li>
<li><strong>Registre cada descarte</strong> com produto, lote, quantidade, motivo e responsável.</li>
<li><strong>Analise as perdas</strong> periodicamente para ajustar compras, produção e porcionamento.</li>
</ol>

<div class="table-scroll" tabindex="0" role="region" aria-label="Tabela: o que registrar por situação">
<table>
<caption>O que registrar em cada situação</caption>
<thead><tr><th scope="col">Situação</th><th scope="col">O que registrar</th><th scope="col">Quem define o prazo</th></tr></thead>
<tbody>
<tr><td>Matéria-prima fechada</td><td>Produto, lote do fabricante, validade do rótulo, data de recebimento</td><td>Fabricante (rótulo)</td></tr>
<tr><td>Ingrediente aberto ou fracionado</td><td>Produto, data de fracionamento, validade após abertura</td><td>Orientação do fabricante, legislação local e critério do responsável técnico</td></tr>
<tr><td>Preparação pronta refrigerada</td><td>Produto, data de preparo, validade, conservação, responsável</td><td>RDC 216/2004 como limite federal; regra local e responsável técnico podem reduzir</td></tr>
<tr><td>Preparação congelada</td><td>Produto, data de preparo, data de congelamento, validade, responsável</td><td>Legislação local e critério validado pelo responsável técnico</td></tr>
<tr><td>Pré-preparo (ex.: hortifrúti higienizado)</td><td>Produto, data e hora do preparo, validade, responsável</td><td>Critério validado pelo responsável técnico</td></tr>
</tbody>
</table>
</div>

<h2>Erros comuns</h2>
<ul>
<li>Etiquetar no fim do turno, por lembrança, em vez de no momento do preparo.</li>
<li>Usar a validade do fabricante para um produto que já foi aberto ou fracionado.</li>
<li>Prazos diferentes entre turnos ou cozinheiros, sem padrão escrito no manual.</li>
<li>Descartar sem registrar motivo e quantidade, o que esconde perdas recorrentes.</li>
<li>Confiar na memória da equipe em vez de uma conferência diária com responsável definido.</li>
</ul>

<h2>Como o Bopra ajuda</h2>
<p>No módulo de <strong>validades e lotes</strong> do Bopra, a equipe registra produto, lote, data de preparo, validade, forma de conservação e responsável. É possível consultar os lotes por prazo, registrar baixas com motivo e autoria e relacionar a produção às fichas técnicas. Os prazos são definidos pela sua equipe técnica: o Bopra organiza o registro, não substitui o critério do responsável técnico.</p>
<p>Nesta fase, o Bopra <strong>não imprime etiquetas</strong>; a identificação física continua sendo feita pelo método que a unidade já usa. <a href="../portal/index.html">Explore o portal</a> ou <a href="../index.html#planos">conheça os planos</a>.</p>
''',
    faq=[
        ('Qual é o prazo de validade de um alimento preparado e refrigerado?',
         'Pela RDC 216/2004, o alimento preparado conservado a 4 °C ou menos deve ser consumido em até 5 dias; entre 4 °C e 5 °C, o prazo deve ser reduzido. Legislações estaduais e municipais podem ser mais restritivas, e o responsável técnico pode adotar prazos menores conforme o processo.'),
        ('O que deve constar na identificação de um alimento manipulado?',
         'No mínimo, a designação do produto, a data de preparo ou de fracionamento e o prazo de validade, conforme a RDC 216/2004. Muitos serviços também registram lote, forma de conservação e responsável, e algumas normas locais, como a Portaria CVS 5/2013 em São Paulo, detalham informações adicionais.'),
        ('O que é PVPS e por que usar?',
         'PVPS significa primeiro que vence, primeiro que sai. É a regra de organizar o estoque para que os itens com validade mais próxima sejam usados antes. Ela reduz desperdício e o risco de usar produtos vencidos, mas só funciona quando a identificação e a conferência diária estão em dia.'),
        ('Preciso registrar o descarte de alimentos vencidos?',
         'Sim, é uma boa prática registrar cada descarte com produto, lote, quantidade, motivo e responsável. O registro demonstra que o controle funciona, ajuda o responsável técnico a encontrar as causas das perdas e apoia ajustes de compra e produção. Verifique também se há exigências locais específicas.'),
        ('O Bopra imprime etiquetas de validade?',
         'Não nesta fase. O Bopra registra produto, lote, data de preparo, validade, forma de conservação e responsável, permite consultar lotes por prazo e registrar baixas com motivo. A identificação física dos alimentos continua sendo feita pelo método que a unidade já utiliza, como etiquetas manuais ou impressora própria.'),
    ],
    sources=[S216, SCVS, SANV],
))

GUIDES.append(dict(
    slug='planilha-temperatura-geladeira-rdc-216',
    lang='pt', pair='registro-temperatura-refrigeradores-camaras',
    title='Planilha de temperatura de geladeira e RDC 216 | Bopra',
    desc='Modelo de planilha de temperatura de geladeira e freezer: o que a RDC 216/2004 diz, campos, frequência, desvios e erros comuns.',
    h1='Planilha de temperatura da geladeira: como registrar conforme a RDC 216',
    eyebrow='Temperaturas',
    lede='Campos essenciais, referências da norma e o que fazer quando a leitura sai da faixa definida.',
    card='Campos da planilha, referências de temperatura com fonte, frequência e conduta diante de desvios.',
    answer='Registre a temperatura de cada equipamento em horários definidos, com data, hora, valor lido, faixa aceitável, responsável e ação tomada quando houver desvio. A RDC 216/2004 exige conservação sob temperatura controlada; os limites numéricos e a frequência devem seguir a legislação local e os critérios validados pelo responsável técnico.',
    body='''
<h2>O que a norma diz</h2>
<p>A <strong>RDC nº 216/2004</strong> estabelece critérios de tempo e temperatura para a conservação de alimentos preparados em serviços de alimentação e exige que os procedimentos de boas práticas estejam descritos e registrados. A tabela abaixo resume referências citadas na norma federal; elas se referem à temperatura do alimento e orientam a faixa definida para cada equipamento.</p>

<div class="table-scroll" tabindex="0" role="region" aria-label="Tabela: referências de temperatura e fonte">
<table>
<caption>Referências de temperatura e respectiva fonte</caption>
<thead><tr><th scope="col">Situação</th><th scope="col">Referência</th><th scope="col">Fonte</th></tr></thead>
<tbody>
<tr><td>Alimento preparado sob refrigeração</td><td>Temperatura inferior a 5 °C</td><td>RDC 216/2004</td></tr>
<tr><td>Alimento preparado congelado</td><td>−18 °C ou inferior</td><td>RDC 216/2004</td></tr>
<tr><td>Conservação a quente</td><td>Acima de 60 °C, por no máximo 6 horas</td><td>RDC 216/2004</td></tr>
<tr><td>Resfriamento após cocção</td><td>De 60 °C para 10 °C em até 2 horas</td><td>RDC 216/2004</td></tr>
<tr><td>Critérios por tipo de alimento (estado de SP)</td><td>Faixas específicas por categoria</td><td>Portaria CVS 5/2013</td></tr>
</tbody>
</table>
</div>
<div class="callout"><p><strong>Atenção:</strong> normas estaduais e municipais podem trazer valores diferentes ou mais restritivos. A faixa de cada equipamento deve seguir a regra local aplicável e os critérios validados pelo responsável técnico. Confira sempre o texto oficial vigente.</p></div>

<h2>Campos da planilha de temperatura</h2>
<div class="table-scroll" tabindex="0" role="region" aria-label="Tabela: exemplo de planilha de temperatura">
<table>
<caption>Exemplo de preenchimento (dados fictícios)</caption>
<thead><tr><th scope="col">Data</th><th scope="col">Hora</th><th scope="col">Equipamento</th><th scope="col">Leitura</th><th scope="col">Faixa definida</th><th scope="col">Situação</th><th scope="col">Ação</th><th scope="col">Responsável</th></tr></thead>
<tbody>
<tr><td>26/10</td><td>07:00</td><td>Geladeira de laticínios</td><td>3 °C</td><td>Conforme critério do RT</td><td>Conforme</td><td>—</td><td>Ana</td></tr>
<tr><td>26/10</td><td>15:00</td><td>Geladeira de laticínios</td><td>8 °C</td><td>Conforme critério do RT</td><td>Desvio</td><td>Porta mal fechada; ajustada, nova leitura às 15:30; RT avaliou os alimentos</td><td>Bruno</td></tr>
</tbody>
</table>
</div>

<h2>Passo a passo</h2>
<ol>
<li><strong>Liste os equipamentos</strong> de cada unidade: geladeiras, câmaras, freezers, balcões térmicos e pass-through.</li>
<li><strong>Defina a faixa aceitável e a frequência</strong> de cada equipamento no Manual de Boas Práticas, conforme a legislação local e a validação do responsável técnico.</li>
<li><strong>Use termômetro calibrado</strong> e confira periodicamente o mostrador do equipamento contra ele.</li>
<li><strong>Registre no momento da leitura</strong>, com número, hora e nome de quem mediu.</li>
<li><strong>Registre a ação</strong> sempre que a leitura sair da faixa e faça nova medição para confirmar a correção.</li>
<li><strong>Revise os registros</strong> periodicamente para identificar equipamentos com desvios recorrentes.</li>
</ol>

<h2>Erros comuns</h2>
<ul>
<li>Preencher a planilha de uma vez, no fim do dia ou da semana.</li>
<li>Escrever apenas “ok” em vez do valor medido.</li>
<li>Anotar o desvio sem registrar o que foi feito com o equipamento e com os alimentos.</li>
<li>Confiar apenas no mostrador do equipamento, sem conferência com termômetro calibrado.</li>
<li>Planilhas de papel perdidas, molhadas ou sem identificação da unidade.</li>
</ul>

<h2>Como o Bopra ajuda</h2>
<p>No Bopra, a equipe registra as <strong>medições por equipamento e por unidade</strong>, com data, hora e autoria. O responsável técnico consulta o histórico e acompanha os desvios; quando necessário, um desvio pode ser tratado como não conformidade, com ação corretiva, responsável, prazo e verificação da eficácia. Os resumos disponíveis podem ser exportados em CSV.</p>
<p>O portal web está disponível para avaliação; os aplicativos Android e iOS estão em desenvolvimento e ainda não estão publicados nas lojas. <a href="../portal/index.html">Explore o portal</a> ou <a href="../index.html#planos">conheça os planos</a>.</p>
''',
    faq=[
        ('Qual a temperatura correta da geladeira em serviços de alimentação?',
         'Para alimentos preparados sob refrigeração, a RDC 216/2004 indica temperatura inferior a 5 °C. Normas estaduais e municipais, como a Portaria CVS 5/2013 em São Paulo, trazem critérios por tipo de alimento. A faixa de cada equipamento deve ser definida e validada pelo responsável técnico da unidade.'),
        ('Com que frequência devo registrar a temperatura?',
         'A frequência deve estar definida no Manual de Boas Práticas e seguir a legislação local. Uma prática comum é registrar ao menos na abertura e no fechamento de cada turno, aumentando a frequência em equipamentos críticos ou após falhas. O essencial é cumprir o que foi definido e registrar no momento da leitura.'),
        ('O que fazer quando a temperatura estiver fora da faixa?',
         'Registre o valor lido e a ação tomada imediatamente: verifique porta, carga e funcionamento, transfira os alimentos se necessário e avalie com o responsável técnico se eles podem ser mantidos ou devem ser descartados. Depois, acompanhe a correção até confirmar que o equipamento voltou à faixa definida.'),
        ('A planilha de temperatura pode ser digital?',
         'Sim, desde que o registro seja confiável, identifique quem mediu, quando e em qual equipamento, e fique disponível para consulta da equipe e da fiscalização. Confirme com a vigilância sanitária local se há exigências de formato. Registros digitais facilitam encontrar desvios e acompanhar as ações corretivas.'),
        ('Como o Bopra ajuda no controle de temperatura?',
         'No Bopra, a equipe registra as medições por equipamento e unidade, com data, hora e autoria. O histórico fica disponível para o responsável técnico, e desvios podem virar não conformidades com ação corretiva e verificação da eficácia. Os aplicativos Android e iOS estão em desenvolvimento e ainda não estão nas lojas.'),
    ],
    sources=[S216, SCVS, SANV],
))

GUIDES.append(dict(
    slug='etiqueta-de-manipulados-anvisa',
    lang='pt', pair='rotulado-alimentos-preparados',
    title='Etiqueta de manipulados: o que a Anvisa exige | Bopra',
    desc='Quais informações a etiqueta de alimentos manipulados precisa ter segundo a RDC 216/2004, modelo de campos, erros comuns e normas locais.',
    h1='Etiqueta de alimentos manipulados: o que a Anvisa exige',
    eyebrow='Identificação',
    lede='Os campos mínimos da norma federal, o que costuma ser acrescentado e como padronizar a identificação na cozinha.',
    card='Campos mínimos da RDC 216/2004, campos recomendados e diferença entre etiqueta interna e rotulagem.',
    answer='A RDC 216/2004 exige que alimentos preparados e ingredientes fracionados sejam identificados com, no mínimo, designação do produto, data de preparo ou de fracionamento e prazo de validade. Normas locais, como a Portaria CVS 5/2013 em São Paulo, podem pedir mais dados. O meio da etiqueta é livre, desde que legível e confiável.',
    body='''
<h2>O que a norma diz</h2>
<p>A <strong>RDC nº 216/2004</strong> não define um modelo de etiqueta, mas determina as informações mínimas de identificação em serviços de alimentação:</p>
<ul>
<li><strong>Alimentos preparados</strong> armazenados ou aguardando transporte: designação do produto, data de preparo e prazo de validade.</li>
<li><strong>Ingredientes não utilizados em sua totalidade</strong>: designação do produto, data de fracionamento e prazo de validade após a abertura ou retirada da embalagem original.</li>
</ul>
<p>Estados e municípios podem detalhar essas exigências. No estado de São Paulo, por exemplo, a Portaria CVS 5/2013 traz regras próprias para os serviços de alimentação. Verifique a norma aplicável à sua unidade e o que está previsto no Manual de Boas Práticas.</p>
<div class="callout"><p><strong>Etiqueta interna não é rotulagem.</strong> Este guia trata da identificação de preparações e ingredientes dentro do serviço de alimentação. Alimentos embalados para venda seguem normas próprias de rotulagem da Anvisa, fora do escopo deste conteúdo.</p></div>

<h2>Modelo de campos da etiqueta</h2>
<div class="table-scroll" tabindex="0" role="region" aria-label="Tabela: campos da etiqueta de manipulados">
<table>
<caption>Campos mínimos e recomendados</caption>
<thead><tr><th scope="col">Campo</th><th scope="col">Exigido pela RDC 216/2004?</th><th scope="col">Observação</th></tr></thead>
<tbody>
<tr><td>Nome do produto (designação)</td><td>Sim</td><td>Use o mesmo nome da ficha técnica ou do cardápio</td></tr>
<tr><td>Data de preparo ou de fracionamento</td><td>Sim</td><td>Preencha no momento do preparo ou da abertura</td></tr>
<tr><td>Prazo de validade</td><td>Sim</td><td>Conforme critérios do manual, validados pelo responsável técnico</td></tr>
<tr><td>Lote</td><td>Recomendado</td><td>Facilita rastrear e registrar descartes</td></tr>
<tr><td>Forma de conservação</td><td>Recomendado</td><td>Refrigerado, congelado ou temperatura ambiente</td></tr>
<tr><td>Responsável</td><td>Recomendado</td><td>Pode ser exigido por norma local; confira</td></tr>
</tbody>
</table>
</div>

<h2>Passo a passo para padronizar</h2>
<ol>
<li><strong>Defina um modelo único</strong> de etiqueta para toda a unidade, com os campos mínimos e os recomendados.</li>
<li><strong>Documente os prazos</strong> por tipo de preparação e ingrediente aberto no Manual de Boas Práticas.</li>
<li><strong>Etiquete no momento</strong> do preparo, do porcionamento ou da abertura da embalagem.</li>
<li><strong>Use material adequado</strong>, legível e resistente à umidade e ao frio.</li>
<li><strong>Treine a equipe</strong> e inclua a conferência das etiquetas nas visitas e rotinas diárias.</li>
</ol>

<h2>Erros comuns</h2>
<ul>
<li>Etiqueta sem prazo de validade, apenas com a data de preparo.</li>
<li>Reaproveitar a etiqueta de um recipiente ao repor o conteúdo com nova produção.</li>
<li>Escrita ilegível ou apagada pela umidade da câmara.</li>
<li>Manter a validade original do fabricante em produtos já abertos.</li>
<li>Prazos diferentes para a mesma preparação, sem padrão documentado.</li>
</ul>

<h2>Como o Bopra ajuda</h2>
<div class="callout callout-warning"><p><strong>O Bopra não imprime etiquetas nesta fase.</strong> A identificação física dos alimentos continua sendo feita pelo método que a unidade já utiliza, como etiquetas manuais ou impressora própria.</p></div>
<p>O que o Bopra faz é <strong>registrar</strong> cada produção com lote, data de preparo, validade, forma de conservação e responsável, ligada ao produto e à ficha técnica. A equipe consulta os lotes por prazo e registra as baixas com motivo e autoria, criando um histórico que complementa a etiqueta física. <a href="../portal/index.html">Explore o portal</a> ou <a href="../index.html#planos">conheça os planos</a>.</p>
''',
    faq=[
        ('Quais informações são obrigatórias na etiqueta de alimentos manipulados?',
         'Pela RDC 216/2004, no mínimo a designação do produto, a data de preparo ou de fracionamento e o prazo de validade. Estados e municípios podem exigir mais, como responsável e forma de conservação. Confirme a norma local e o que está previsto no Manual de Boas Práticas da unidade.'),
        ('Etiqueta escrita à mão é aceita?',
         'Em geral, sim. A norma federal exige a identificação, não um meio específico de impressão. A etiqueta precisa ser legível, resistente à umidade e ao frio e preenchida no momento do preparo. Verifique se a vigilância sanitária local ou o manual da unidade estabelecem algum padrão adicional.'),
        ('Etiqueta de manipulados é o mesmo que rotulagem de alimentos?',
         'Não. A etiqueta de manipulados é a identificação interna de preparações e ingredientes fracionados no serviço de alimentação. A rotulagem de alimentos embalados para venda segue outras normas da Anvisa, com exigências próprias, como informação nutricional e lista de ingredientes, e não é tratada neste guia.'),
        ('Como definir o prazo de validade que vai na etiqueta?',
         'Use os limites da legislação federal e local como teto e documente no Manual de Boas Práticas os prazos adotados para cada preparação e ingrediente aberto. Para preparações refrigeradas a 4 °C ou menos, a RDC 216/2004 prevê consumo em até 5 dias. O responsável técnico valida os critérios.'),
        ('O Bopra imprime etiquetas?',
         'Não nesta fase. O Bopra registra lote, data de preparo, validade, forma de conservação e responsável de cada produção, permite consultar lotes por prazo e registrar baixas com motivo. A etiqueta física continua sendo feita pelo método que a unidade já usa, como etiquetas manuais ou impressora própria.'),
    ],
    sources=[S216, SCVS, SANV],
))

GUIDES.append(dict(
    slug='checklist-boas-praticas-rdc-216-275',
    lang='pt', pair='checklist-bpm-servicios-de-alimentos',
    title='Checklist de boas práticas: RDC 216 e RDC 275 | Bopra',
    desc='Como montar e aplicar um checklist de boas práticas com base na RDC 216/2004 e na lista de verificação da RDC 275/2002, com erros comuns.',
    h1='Checklist de boas práticas: como usar a RDC 216 e a RDC 275',
    eyebrow='Visitas e checklists',
    lede='Para quem cada norma foi feita, como adaptar a lista de verificação e como transformar achados em ações acompanhadas.',
    card='Diferença entre as normas, blocos do checklist, classificação da RDC 275 e acompanhamento de não conformidades.',
    answer='Use a RDC 216/2004 como base para serviços de alimentação e adapte a lista de verificação do Anexo II da RDC 275/2002, criada para estabelecimentos produtores e industrializadores. Organize o checklist por blocos, registre evidências, trate cada não conformidade com ação corretiva e prazo e verifique a eficácia na visita seguinte.',
    body='''
<h2>O que cada norma diz</h2>
<div class="table-scroll" tabindex="0" role="region" aria-label="Tabela: comparação entre RDC 216 e RDC 275">
<table>
<caption>RDC 216/2004 e RDC 275/2002 lado a lado</caption>
<thead><tr><th scope="col">Norma</th><th scope="col">Para quem</th><th scope="col">O que traz</th></tr></thead>
<tbody>
<tr><td>RDC 216/2004</td><td>Serviços de alimentação (restaurantes, cozinhas industriais, cantinas, padarias, bufês e similares)</td><td>Requisitos de boas práticas, Manual de Boas Práticas e Procedimentos Operacionais Padronizados (POPs)</td></tr>
<tr><td>RDC 275/2002</td><td>Estabelecimentos produtores e industrializadores de alimentos</td><td>POPs (Anexo I) e Lista de Verificação das Boas Práticas de Fabricação (Anexo II), com classificação por percentual de atendimento</td></tr>
</tbody>
</table>
</div>
<p>A lista de verificação da RDC 275/2002 é muito usada como base para checklists em serviços de alimentação, mas precisa ser <strong>adaptada</strong>: os requisitos aplicáveis a restaurantes e cozinhas vêm da RDC 216/2004 e das normas estaduais e municipais. Pela RDC 275/2002, o estabelecimento é classificado pelo percentual de itens atendidos: Grupo 1 (76% a 100%), Grupo 2 (51% a 75%) e Grupo 3 (0% a 50%).</p>

<h2>Blocos de um checklist de boas práticas</h2>
<ul>
<li>Edificação, instalações, equipamentos, móveis e utensílios</li>
<li>Higienização de instalações, equipamentos e utensílios</li>
<li>Controle integrado de vetores e pragas urbanas</li>
<li>Abastecimento de água e manejo de resíduos</li>
<li>Manipuladores: saúde, higiene e capacitação</li>
<li>Matérias-primas, ingredientes e embalagens: recebimento e armazenamento</li>
<li>Preparação do alimento, armazenamento e transporte do alimento preparado</li>
<li>Exposição ao consumo</li>
<li>Documentação e registro: Manual de Boas Práticas e POPs</li>
<li>Responsabilidade técnica e capacitação</li>
</ul>

<h2>Passo a passo para aplicar</h2>
<ol>
<li><strong>Monte o checklist</strong> a partir da RDC 216/2004, das normas locais e, se útil, da lista da RDC 275/2002, removendo itens que não se aplicam.</li>
<li><strong>Defina a resposta de cada item</strong>: conforme, não conforme ou não se aplica, com campo para observação e evidência.</li>
<li><strong>Aplique na visita técnica</strong>, observando a rotina real, não apenas os documentos.</li>
<li><strong>Abra uma não conformidade</strong> para cada desvio, com ação corretiva, responsável e prazo.</li>
<li><strong>Verifique a eficácia</strong> na visita seguinte e só encerre quando o problema não se repetir.</li>
<li><strong>Compare os resultados</strong> entre visitas e unidades para priorizar treinamentos e investimentos.</li>
</ol>

<h2>Erros comuns</h2>
<ul>
<li>Copiar a lista da RDC 275 sem adaptar ao serviço de alimentação.</li>
<li>Marcar “não conforme” sem descrever o que foi observado.</li>
<li>Abrir ações corretivas sem responsável ou prazo.</li>
<li>Encerrar a não conformidade sem verificar se a ação funcionou.</li>
<li>Guardar checklists em papel sem histórico comparável entre visitas.</li>
</ul>

<h2>Como o Bopra ajuda</h2>
<p>No Bopra, o responsável técnico ou a consultoria abre <strong>visitas técnicas com checklists</strong>, registra o que foi observado e vincula cada <strong>não conformidade</strong> à visita, com ação corretiva, responsável, prazo e verificação da eficácia. A agenda organiza as próximas visitas, e a área de documentos reúne POPs e materiais da unidade. O histórico pode ser consultado por unidade e os resumos disponíveis podem ser exportados em CSV.</p>
<p>Nesta fase, o Bopra <strong>não gera dossiê em PDF</strong>. <a href="../portal/index.html">Explore o portal</a> ou <a href="../index.html#planos">conheça os planos</a>.</p>
''',
    faq=[
        ('Qual a diferença entre a RDC 216 e a RDC 275?',
         'A RDC 216/2004 traz as boas práticas para serviços de alimentação, como restaurantes, cozinhas industriais e cantinas. A RDC 275/2002 trata de POPs e traz uma lista de verificação para estabelecimentos produtores e industrializadores de alimentos. Muitos profissionais adaptam essa lista para avaliar serviços de alimentação.'),
        ('Posso usar a lista de verificação da RDC 275 em um restaurante?',
         'Pode servir de referência, mas deve ser adaptada. A lista da RDC 275/2002 foi feita para produtores e industrializadores; em restaurantes, os requisitos aplicáveis vêm da RDC 216/2004 e das normas locais. Remova os itens que não se aplicam e inclua os exigidos para serviços de alimentação.'),
        ('Como funciona a classificação da RDC 275?',
         'A RDC 275/2002 classifica o estabelecimento pelo percentual de itens atendidos na lista de verificação: Grupo 1, de 76% a 100%; Grupo 2, de 51% a 75%; e Grupo 3, de 0% a 50%. Use o texto oficial como referência e documente os critérios adotados quando adaptar a lista.'),
        ('Com que frequência aplicar o checklist de boas práticas?',
         'Não há uma frequência única definida na norma federal. A periodicidade costuma ser definida pelo responsável técnico conforme o risco, o porte e o histórico da unidade, por exemplo em visitas mensais, com rotinas diárias para itens críticos. Normas locais e contratos de consultoria podem estabelecer frequências específicas.'),
        ('O Bopra gera relatório em PDF do checklist?',
         'Não nesta fase. O Bopra registra visitas e checklists, vincula não conformidades com ação corretiva, responsável, prazo e verificação da eficácia, e permite consultar o histórico e exportar os resumos disponíveis em CSV. A geração de dossiê em PDF ainda não está disponível.'),
    ],
    sources=[S216, S275, SCVS, SANV],
))

# ---------------------------------------------------------------------------
# Guías en español (Latinoamérica). Cada regla indica el país al que pertenece
# y se apoya en el texto oficial citado en "Fuentes". Cuando el valor no está
# verificado en el texto oficial, el contenido queda genérico a propósito.
# ---------------------------------------------------------------------------

ES_BOPRA = '''<h2>Cómo encaja Bopra</h2>
<p>Bopra nació en Brasil para nutricionistas, consultorías y servicios de alimentación, y está en <strong>acceso anticipado</strong> para Latinoamérica hispanohablante. Hoy la plataforma funciona en portugués; la versión en español está en preparación.</p>
<p>{texto} <a href="../index.html">Conozca el acceso anticipado de Bopra en español</a>.</p>
'''

GUIDES.append(dict(
    slug='control-de-vencimientos-alimentos-preparados',
    lang='es', pair='controle-de-validade-alimentos-manipulados',
    title='Control de vencimientos de alimentos preparados | Bopra',
    desc='Cómo controlar vencimientos y rotular alimentos preparados: PEPS, registros, tabla por situación y qué dicen Codex, México, Colombia y Argentina.',
    h1='Cómo controlar el vencimiento y la rotulación de alimentos preparados',
    eyebrow='Vencimientos y lotes',
    lede='Un método práctico para identificar preparaciones e insumos abiertos, aplicar PEPS y registrar descartes, con la referencia normativa de cada país.',
    card='Identificación, fecha límite de uso, PEPS y registro de descartes, con referencias de México, Colombia y Argentina.',
    answer='Rotule cada preparación o insumo abierto con nombre, fecha de elaboración o apertura y fecha límite de uso; ordene el almacenamiento por PEPS (primeras entradas, primeras salidas); revise a diario y registre cada descarte con motivo y responsable. Los plazos los define el responsable técnico según la normativa de su país y el proceso.',
    body='''
<h2>Qué dice la normativa</h2>
<p>No existe una regla única para toda Latinoamérica. El <strong>Codex Alimentarius</strong> (CXC 1-1969) da la base internacional: pide controlar el tiempo y la temperatura según la vida útil prevista del producto y conservar registros por un período superior a esa vida útil o el que fije la autoridad competente. Cada país la concreta a su manera:</p>
<ul>
<li><strong>México — NOM-251-SSA1-2009:</strong> no utilizar materias primas con fecha de caducidad vencida (5.6.2), tenerlas identificadas (5.6.3) y almacenarlas e identificarlas de manera que se pueda aplicar un sistema PEPS (5.6.9). En servicios de alimentos, los sobrantes del día solo pueden reutilizarse una vez, en buen estado y en alimentos que se van a cocinar (7.4.10).</li>
<li><strong>Colombia — Resolución 2674 de 2013:</strong> en el almacenamiento exige un control de primeras entradas y primeras salidas, identificar claramente los productos y llevar registros de uso, procedencia, calidad y tiempo de vida. Los productos vencidos van a un área exclusiva identificada, con libro de registro de cantidades y destino final (artículo 28).</li>
<li><strong>Argentina — Código Alimentario Argentino, Capítulo II:</strong> el artículo 139 establece que, en los establecimientos donde se preparan platos de comida, estos no pueden guardarse más de 24 horas una vez hechos, y prohíbe usar las sobras para elaborar nuevos platos.</li>
</ul>
<div class="callout"><p><strong>Importante:</strong> provincias, estados, departamentos y municipios pueden tener reglas propias o más estrictas. Confirme con la autoridad sanitaria local y deje los plazos escritos en su manual de buenas prácticas.</p></div>

<h2>Paso a paso para organizar el control</h2>
<ol>
<li><strong>Mapee lo que necesita control:</strong> materias primas, insumos abiertos o fraccionados, preelaborados y preparaciones listas.</li>
<li><strong>Defina por escrito la vida útil</strong> de cada tipo de producto, respetando el rótulo del fabricante, la normativa local y el criterio del responsable técnico.</li>
<li><strong>Rotule en el momento</strong> de elaborar, porcionar o abrir el envase, nunca al final del turno.</li>
<li><strong>Almacene por PEPS:</strong> lo que vence primero, adelante y a la vista.</li>
<li><strong>Revise a diario</strong> cámaras, refrigeradores y depósito seco, y separe lo que vence en el día.</li>
<li><strong>Registre cada descarte</strong> con producto, lote, cantidad, motivo y responsable.</li>
<li><strong>Analice las pérdidas</strong> con regularidad para ajustar compras, producción y porciones.</li>
</ol>

<div class="table-scroll" tabindex="0" role="region" aria-label="Tabla: qué registrar en cada situación">
<table>
<caption>Qué registrar en cada situación</caption>
<thead><tr><th scope="col">Situación</th><th scope="col">Qué registrar</th><th scope="col">Quién define el plazo</th></tr></thead>
<tbody>
<tr><td>Materia prima cerrada</td><td>Producto, lote del fabricante, fecha de vencimiento o caducidad del rótulo, fecha de recepción</td><td>Fabricante (rótulo)</td></tr>
<tr><td>Insumo abierto o fraccionado</td><td>Producto, fecha de apertura, fecha límite de uso</td><td>Indicación del fabricante, normativa local y responsable técnico</td></tr>
<tr><td>Preparación lista refrigerada</td><td>Producto, fecha de elaboración, fecha límite de uso, conservación, responsable</td><td>Normativa de su país (en Argentina, el art. 139 del CAA fija 24 horas para platos de comida) y responsable técnico</td></tr>
<tr><td>Preparación congelada</td><td>Producto, fecha de elaboración y de congelación, fecha límite de uso, responsable</td><td>Normativa local y criterio validado por el responsable técnico</td></tr>
<tr><td>Producto vencido o rechazado</td><td>Producto, lote, cantidad, motivo, destino, responsable</td><td>Registro obligatorio en algunos países (en Colombia, art. 28 de la Res. 2674/2013)</td></tr>
</tbody>
</table>
</div>

<h2>Errores comunes</h2>
<ul>
<li>Rotular al final del turno, de memoria, en lugar de hacerlo al elaborar.</li>
<li>Mantener la fecha del fabricante en un producto que ya fue abierto o fraccionado.</li>
<li>Plazos distintos según el turno o el cocinero, sin un criterio escrito.</li>
<li>Descartar sin registrar motivo ni cantidad, lo que oculta pérdidas recurrentes.</li>
<li>Copiar plazos de otro país sin confirmar la normativa local.</li>
</ul>
''' + ES_BOPRA.format(texto='En la plataforma, el equipo registra lotes con fecha de elaboración, vencimiento, forma de conservación y responsable, consulta los lotes por plazo y registra bajas con motivo y autoría. Bopra no imprime etiquetas en esta fase: la rotulación física sigue con el método que ya usa su cocina.'),
    faq=[
        ('¿Cuánto tiempo puede guardarse un alimento preparado en el refrigerador?',
         'Depende del país, del producto y del proceso. En Argentina, el artículo 139 del Código Alimentario Argentino fija que los platos de comida no pueden guardarse más de 24 horas una vez hechos. En otros países, el plazo lo define el responsable técnico según la normativa local, la temperatura de conservación y el tipo de preparación.'),
        ('¿Qué datos debe tener la identificación de un alimento preparado?',
         'Como buena práctica: nombre del producto, fecha de elaboración o apertura, fecha límite de uso, forma de conservación y responsable. La NOM-251 en México y la Resolución 2674 en Colombia exigen identificar los productos almacenados para permitir la rotación PEPS; confirme si la autoridad sanitaria local pide campos específicos.'),
        ('¿Qué es PEPS y por qué aplicarlo?',
         'PEPS significa primeras entradas, primeras salidas: los productos rotan según su fecha de recepción o su vida útil, de modo que lo que vence primero se usa primero. La NOM-251 de México lo define y lo exige, y la Resolución 2674 de Colombia pide un control de PEPS en el almacenamiento.'),
        ('¿Hay que registrar el descarte de productos vencidos?',
         'Es una buena práctica en cualquier país y, en algunos casos, una obligación. En Colombia, la Resolución 2674 de 2013 pide guardar los productos vencidos en un área exclusiva y llevar un libro de registro con fecha, cantidad y destino final. Registrar el motivo ayuda además a reducir pérdidas recurrentes.'),
        ('¿Bopra imprime etiquetas de vencimiento?',
         'No en esta fase. Bopra registra lotes con fecha de elaboración, vencimiento, conservación y responsable, y permite consultar los lotes por plazo y registrar bajas con motivo. La rotulación física sigue con el método que ya usa su cocina. La plataforma está hoy en portugués y la versión en español está en preparación.'),
    ],
    sources=[CODEX, NOM251, R2674, CAA2],
))

GUIDES.append(dict(
    slug='registro-temperatura-refrigeradores-camaras',
    lang='es', pair='planilha-temperatura-geladeira-rdc-216',
    title='Registro de temperatura de refrigeradores y cámaras | Bopra',
    desc='Cómo registrar la temperatura de refrigeradores, congeladores y cámaras: campos, frecuencia, desvíos y valores de México, Colombia y Argentina.',
    h1='Registro de temperatura de refrigeradores y cámaras: cómo hacerlo bien',
    eyebrow='Temperaturas',
    lede='Qué anotar en cada lectura, qué valores fija cada país y qué hacer cuando la temperatura sale del rango definido.',
    card='Campos del registro, valores de referencia por país con su fuente, frecuencia y qué hacer ante un desvío.',
    answer='Registre la temperatura de cada equipo en horarios definidos, anotando fecha, hora, valor leído, rango aceptable, responsable y acción tomada ante un desvío. El rango depende del país: en México la NOM-251 fija refrigeración a 7 °C como máximo; en Colombia la Resolución 2674 indica 4 °C ± 2 °C y congelación a −18 °C o menos.',
    body='''
<h2>Qué dice la normativa</h2>
<p>El <strong>Codex Alimentarius</strong> (CXC 1-1969) señala el control inadecuado del tiempo y la temperatura como uno de los fallos más comunes. Pide validar los sistemas de control de temperatura, monitorearlos y registrarlos cuando corresponda, y comprobar y calibrar los dispositivos de medición. Los valores numéricos los fija cada país:</p>

<div class="table-scroll" tabindex="0" role="region" aria-label="Tabla: valores de temperatura por país y fuente">
<table>
<caption>Valores de referencia por país y su fuente</caption>
<thead><tr><th scope="col">País y norma</th><th scope="col">Refrigeración</th><th scope="col">Congelación</th><th scope="col">Otros puntos</th></tr></thead>
<tbody>
<tr><td>México — NOM-251-SSA1-2009</td><td>Equipos a 7 °C como máximo (5.5.2); alimentos que se sirven fríos a 7 °C o menos (7.3.3)</td><td>Temperatura que permita la congelación del producto (5.5.3)</td><td>Equipos con termómetro o dispositivo de registro accesible (5.2.5); calientes a más de 60 °C (7.3.3); recalentar a 74 °C como mínimo (7.3.2)</td></tr>
<tr><td>Colombia — Resolución 2674 de 2013</td><td>No mayor de 4 °C ± 2 °C (art. 18, requisitos higiénicos de fabricación)</td><td>−18 °C o menos en el almacenamiento (art. 28)</td><td>Control de temperatura y humedad; dispositivos de registro inspeccionados a intervalos regulares y con exactitud comprobada (art. 28); calientes a más de 60 °C (art. 18)</td></tr>
<tr><td>Argentina — Código Alimentario Argentino, Cap. II</td><td>Equipos de frío que garanticen temperaturas adecuadas a cada tipo de alimento (art. 18)</td><td>Según el tipo de producto</td><td>Los valores varían por categoría de alimento y por jurisdicción; confirme con la autoridad sanitaria local</td></tr>
</tbody>
</table>
</div>
<div class="callout"><p><strong>Atención:</strong> estos valores se refieren a la norma nacional citada. Normas locales o de producto pueden ser más estrictas. El rango de cada equipo debe quedar escrito y validado por el responsable técnico; consulte siempre el texto oficial vigente.</p></div>

<h2>Campos del registro de temperatura</h2>
<div class="table-scroll" tabindex="0" role="region" aria-label="Tabla: ejemplo de registro de temperatura">
<table>
<caption>Ejemplo de llenado (datos ficticios)</caption>
<thead><tr><th scope="col">Fecha</th><th scope="col">Hora</th><th scope="col">Equipo</th><th scope="col">Lectura</th><th scope="col">Rango definido</th><th scope="col">Estado</th><th scope="col">Acción</th><th scope="col">Responsable</th></tr></thead>
<tbody>
<tr><td>27/10</td><td>07:00</td><td>Cámara de lácteos</td><td>3 °C</td><td>Según criterio del responsable técnico</td><td>Conforme</td><td>—</td><td>Ana</td></tr>
<tr><td>27/10</td><td>15:00</td><td>Cámara de lácteos</td><td>9 °C</td><td>Según criterio del responsable técnico</td><td>Desvío</td><td>Puerta mal cerrada; corregida, nueva lectura a las 15:30; el responsable evaluó los alimentos</td><td>Bruno</td></tr>
</tbody>
</table>
</div>

<h2>Paso a paso</h2>
<ol>
<li><strong>Liste los equipos</strong> de cada local: refrigeradores, cámaras, congeladores, vitrinas y mesas frías o calientes.</li>
<li><strong>Defina el rango y la frecuencia</strong> de cada equipo en el manual de buenas prácticas, según la normativa de su país y el criterio del responsable técnico.</li>
<li><strong>Use un termómetro verificado</strong> y compare periódicamente el visor del equipo contra él.</li>
<li><strong>Anote en el momento de la lectura</strong>, con el valor, la hora y el nombre de quien midió.</li>
<li><strong>Registre la acción</strong> cada vez que la lectura salga del rango y vuelva a medir para confirmar la corrección.</li>
<li><strong>Revise los registros</strong> con regularidad para detectar equipos con desvíos repetidos.</li>
</ol>

<h2>Errores comunes</h2>
<ul>
<li>Completar la planilla de una sola vez al final del día o de la semana.</li>
<li>Escribir solo “ok” en lugar del valor medido.</li>
<li>Anotar el desvío sin registrar qué se hizo con el equipo y con los alimentos.</li>
<li>Confiar solo en el visor del equipo, sin comparar con un termómetro verificado.</li>
<li>Usar valores de otro país sin confirmar la normativa local.</li>
</ul>
''' + ES_BOPRA.format(texto='En la plataforma, el equipo registra las mediciones por equipo y por local, con fecha, hora y autoría; el responsable técnico consulta el historial y puede tratar un desvío como no conformidad, con acción correctiva, responsable y plazo. Los resúmenes disponibles se exportan en CSV.'),
    faq=[
        ('¿Cuál es la temperatura correcta de un refrigerador en un servicio de alimentos?',
         'Depende del país. En México, la NOM-251-SSA1-2009 fija que los equipos de refrigeración se mantengan a 7 °C como máximo. En Colombia, la Resolución 2674 de 2013 indica refrigeración no mayor de 4 °C ± 2 °C. En otros países, confirme el valor con la autoridad sanitaria local y el responsable técnico.'),
        ('¿A qué temperatura debe estar el congelador?',
         'En Colombia, la Resolución 2674 de 2013 indica que la temperatura de congelación en el almacenamiento debe ser de −18 °C o menos. En México, la NOM-251 pide una temperatura que permita la congelación del producto, sin fijar un número. En otros países, siga la normativa local y la indicación del fabricante.'),
        ('¿Con qué frecuencia hay que registrar la temperatura?',
         'Las normas citadas no fijan una frecuencia única para todos los servicios de alimentos. Defínala en el manual de buenas prácticas según el riesgo y la normativa local; una práctica común es registrar al abrir y al cerrar cada turno, y con más frecuencia en equipos críticos o después de una falla.'),
        ('¿Qué hacer cuando la temperatura está fuera del rango?',
         'Anote el valor y la acción de inmediato: revise puerta, carga y funcionamiento, traslade los alimentos si hace falta y evalúe con el responsable técnico si pueden conservarse o deben descartarse. Después, vuelva a medir hasta confirmar que el equipo regresó al rango definido y deje la corrección registrada.'),
        ('¿Bopra está disponible en español para registrar temperaturas?',
         'Bopra está en acceso anticipado para Latinoamérica hispanohablante. Hoy la plataforma funciona en portugués y la versión en español está en preparación. Permite registrar mediciones por equipo y local con fecha, hora y autoría, consultar el historial y tratar desvíos como no conformidades con acción correctiva y plazo.'),
    ],
    sources=[CODEX, NOM251, R2674, CAA2],
))

GUIDES.append(dict(
    slug='checklist-bpm-servicios-de-alimentos',
    lang='es', pair='checklist-boas-praticas-rdc-216-275',
    title='Checklist de BPM para servicios de alimentos | Bopra',
    desc='Cómo armar y aplicar un checklist de buenas prácticas de manufactura (BPM) en restaurantes y cocinas, con la norma de referencia de cada país.',
    h1='Checklist de BPM para servicios de alimentos: cómo armarlo y aplicarlo',
    eyebrow='Visitas y checklists',
    lede='Qué norma usar como base en cada país, qué bloques incluir y cómo convertir cada hallazgo en una acción con seguimiento.',
    card='Norma de base por país, bloques del checklist y seguimiento de no conformidades hasta verificar la eficacia.',
    answer='Arme el checklist con la norma sanitaria de su país como base, como la NOM-251 en México, la Resolución 2674 en Colombia o el Código Alimentario Argentino, y use el Codex CXC 1-1969 como guía general. Organícelo por bloques, registre evidencias, asigne a cada no conformidad una acción, un responsable y un plazo, y verifique la eficacia.',
    body='''
<h2>Qué norma usar como base</h2>
<div class="table-scroll" tabindex="0" role="region" aria-label="Tabla: norma de referencia por país">
<table>
<caption>Norma de referencia de buenas prácticas por país</caption>
<thead><tr><th scope="col">Ámbito</th><th scope="col">Norma</th><th scope="col">Qué aporta al checklist</th></tr></thead>
<tbody>
<tr><td>Internacional</td><td>Codex Alimentarius CXC 1-1969</td><td>Buenas prácticas de higiene (BPH) y, en una segunda parte, el sistema HACCP con sus siete principios</td></tr>
<tr><td>México</td><td>NOM-251-SSA1-2009</td><td>Requisitos generales (capítulo 5) y un capítulo propio para establecimientos de servicio de alimentos o bebidas (capítulo 7): temperaturas, manipulación, limpieza e higiene del personal</td></tr>
<tr><td>Colombia</td><td>Resolución 2674 de 2013</td><td>Capítulo VIII para restaurantes y establecimientos gastronómicos (arts. 32 a 36) y plan de saneamiento escrito con procedimientos, cronogramas, registros, listas de chequeo y responsables (art. 26)</td></tr>
<tr><td>Argentina</td><td>Código Alimentario Argentino, Capítulo II</td><td>Condiciones de locales de expendio (art. 18), de cocinas y comedores (arts. 138 a 143) y, para elaboradores que implementen HACCP, BPM y POES como prerrequisitos (art. 18 bis)</td></tr>
</tbody>
</table>
</div>
<p>Provincias, estados y municipios suelen tener reglamentos propios. El checklist debe combinar la norma nacional, la local y el manual de buenas prácticas del establecimiento.</p>

<h2>Bloques de un checklist de BPM</h2>
<ul>
<li>Instalaciones, equipos y utensilios: estado, materiales y mantenimiento</li>
<li>Limpieza y desinfección de superficies, equipos y utensilios</li>
<li>Control integrado de plagas</li>
<li>Agua potable y manejo de residuos</li>
<li>Personal: salud, higiene, vestimenta y capacitación</li>
<li>Recepción y almacenamiento de materias primas, con rotación PEPS</li>
<li>Control de tiempo y temperatura en cocción, enfriamiento, conservación y recalentamiento</li>
<li>Prevención de la contaminación cruzada y gestión de alérgenos</li>
<li>Exhibición y servicio de alimentos</li>
<li>Documentación y registros: manual, procedimientos y planillas</li>
</ul>

<h2>Paso a paso para aplicarlo</h2>
<ol>
<li><strong>Arme el checklist</strong> a partir de la norma de su país y de la reglamentación local, quitando lo que no aplica a su tipo de servicio.</li>
<li><strong>Defina la respuesta de cada ítem:</strong> cumple, no cumple o no aplica, con espacio para observación y evidencia.</li>
<li><strong>Aplíquelo en la visita</strong> observando la rutina real, no solo los documentos.</li>
<li><strong>Abra una no conformidad</strong> por cada desvío, con acción correctiva, responsable y plazo.</li>
<li><strong>Verifique la eficacia</strong> en la visita siguiente y cierre solo cuando el problema no se repita.</li>
<li><strong>Compare resultados</strong> entre visitas y locales para priorizar capacitación e inversiones.</li>
</ol>

<h2>Errores comunes</h2>
<ul>
<li>Copiar un checklist de industria o de otro país sin adaptarlo al servicio de alimentos.</li>
<li>Marcar “no cumple” sin describir lo observado.</li>
<li>Abrir acciones correctivas sin responsable ni plazo.</li>
<li>Cerrar la no conformidad sin comprobar que la acción funcionó.</li>
<li>Guardar checklists en papel sin historial comparable entre visitas.</li>
</ul>
''' + ES_BOPRA.format(texto='En la plataforma, el responsable técnico o la consultoría registra visitas con checklists y vincula cada no conformidad a la visita, con acción correctiva, responsable, plazo y verificación de eficacia. El historial se consulta por local y los resúmenes disponibles se exportan en CSV; Bopra no genera informes en PDF en esta fase.'),
    faq=[
        ('¿Qué son las BPM en un servicio de alimentos?',
         'Las buenas prácticas de manufactura, también llamadas buenas prácticas de higiene, son las condiciones y procedimientos que reducen el riesgo de contaminar los alimentos: instalaciones, limpieza, plagas, agua, personal, temperaturas y registros. El Codex CXC 1-1969 las describe como la base de todo control de peligros eficaz.'),
        ('¿Qué norma de BPM se aplica a un restaurante?',
         'Depende del país. En México, la NOM-251-SSA1-2009 incluye un capítulo para establecimientos de servicio de alimentos o bebidas. En Colombia, la Resolución 2674 de 2013 tiene un capítulo para restaurantes y establecimientos gastronómicos. En Argentina, rige el Capítulo II del Código Alimentario Argentino, junto con la normativa de cada jurisdicción.'),
        ('¿El HACCP es obligatorio para un restaurante?',
         'No hay una respuesta única. La NOM-251 de México indica que los establecimientos pueden implementar HACCP y que es obligatorio cuando la norma del producto lo establezca. En Argentina, el Código Alimentario exige BPM y POES como prerrequisitos a los elaboradores que implementen HACCP. Confirme la exigencia con la autoridad sanitaria de su país.'),
        ('¿Con qué frecuencia aplicar el checklist de BPM?',
         'Las normas citadas no fijan una frecuencia única para la autoinspección. El responsable técnico suele definirla según el riesgo, el tamaño y el historial del local, por ejemplo con visitas mensuales y controles diarios de los puntos críticos. La normativa local o el contrato de consultoría pueden fijar frecuencias específicas.'),
        ('¿Bopra genera informes en PDF del checklist?',
         'No en esta fase. Bopra registra visitas y checklists, vincula no conformidades con acción correctiva, responsable, plazo y verificación de eficacia, y exporta los resúmenes disponibles en CSV. La plataforma está hoy en portugués y la versión en español está en preparación, en acceso anticipado.'),
    ],
    sources=[CODEX, NOM251, R2674, CAA2],
))

GUIDES.append(dict(
    slug='rotulado-alimentos-preparados',
    lang='es', pair='etiqueta-de-manipulados-anvisa',
    title='Etiqueta de alimentos preparados: qué incluir | Bopra',
    desc='Qué datos debe tener la etiqueta interna de alimentos preparados, en qué se diferencia del rotulado de envasados y qué piden México, Colombia y Argentina.',
    h1='Etiqueta de alimentos preparados: qué incluir y qué exige cada país',
    eyebrow='Identificación',
    lede='Los datos que conviene registrar en la etiqueta interna, la diferencia con el rotulado de envasados y cómo estandarizar la identificación en la cocina.',
    card='Datos de la etiqueta interna, diferencia con el rotulado de alimentos envasados y referencias por país.',
    answer='La etiqueta interna de un alimento preparado debe permitir saber qué es, cuándo se elaboró o abrió y hasta cuándo puede usarse; suele incluir también conservación, lote y responsable. Las normas de México, Colombia y Argentina exigen identificar los productos almacenados; los campos exactos dependen de la autoridad local. El rotulado de envasados sigue otras reglas.',
    body='''
<h2>Qué dice la normativa</h2>
<p>Las normas nacionales consultadas exigen <strong>identificar</strong> los productos, pero no definen un modelo único de etiqueta interna para cocinas:</p>
<ul>
<li><strong>México — NOM-251-SSA1-2009:</strong> las materias primas deben estar identificadas (5.6.3) y los alimentos deben almacenarse e identificarse de manera que se pueda aplicar un sistema PEPS (5.6.9).</li>
<li><strong>Colombia — Resolución 2674 de 2013:</strong> en el almacenamiento, los insumos, materias primas y productos terminados deben identificarse claramente, con registros de uso, procedencia, calidad y tiempo de vida (artículo 28).</li>
<li><strong>Argentina — Código Alimentario Argentino, Capítulo II:</strong> los platos de comida no pueden guardarse más de 24 horas una vez hechos (artículo 139), por lo que la etiqueta debe mostrar con claridad cuándo se elaboraron.</li>
<li><strong>Internacional — Codex CXC 1-1969:</strong> todo alimento debe llevar o ir acompañado de información suficiente para que quien lo recibe pueda manipularlo, almacenarlo y usarlo de forma inocua.</li>
</ul>
<div class="callout"><p><strong>Etiqueta interna no es rotulado comercial.</strong> Esta guía trata de la identificación de preparaciones e insumos dentro de la cocina. Los alimentos envasados para la venta siguen reglas propias de rotulado: el Capítulo V del Código Alimentario Argentino (Reglamento Técnico Mercosur), la NOM-051-SCFI/SSA1-2010 en México y, en Colombia, la norma de rotulado que cita la Resolución 2674 de 2013. Ese tema queda fuera de esta guía.</p></div>

<h2>Modelo de campos de la etiqueta</h2>
<div class="table-scroll" tabindex="0" role="region" aria-label="Tabla: campos de la etiqueta interna">
<table>
<caption>Campos recomendados para la etiqueta interna</caption>
<thead><tr><th scope="col">Campo</th><th scope="col">Por qué incluirlo</th><th scope="col">Observación</th></tr></thead>
<tbody>
<tr><td>Nombre del producto</td><td>Identificación exigida en México, Colombia y Argentina</td><td>Use el mismo nombre de la receta estándar o del menú</td></tr>
<tr><td>Fecha de elaboración o apertura</td><td>Permite aplicar PEPS y, en Argentina, controlar el límite de 24 horas</td><td>Complete en el momento de elaborar o abrir</td></tr>
<tr><td>Fecha límite de uso</td><td>Evita depender de la memoria del equipo</td><td>Según el criterio escrito del responsable técnico y la normativa local</td></tr>
<tr><td>Forma de conservación</td><td>Recomendado</td><td>Refrigerado, congelado o temperatura ambiente</td></tr>
<tr><td>Lote</td><td>Recomendado</td><td>Facilita rastrear y registrar descartes</td></tr>
<tr><td>Responsable</td><td>Recomendado</td><td>Puede ser exigido por la autoridad local; confirme</td></tr>
</tbody>
</table>
</div>

<h2>Paso a paso para estandarizar</h2>
<ol>
<li><strong>Defina un modelo único</strong> de etiqueta para todo el local, con los campos elegidos.</li>
<li><strong>Documente los plazos</strong> por tipo de preparación e insumo abierto en el manual de buenas prácticas.</li>
<li><strong>Rotule en el momento</strong> de elaborar, porcionar o abrir el envase.</li>
<li><strong>Use material adecuado</strong>, legible y resistente a la humedad y al frío.</li>
<li><strong>Capacite al equipo</strong> e incluya la revisión de etiquetas en las visitas y rutinas diarias.</li>
</ol>

<h2>Errores comunes</h2>
<ul>
<li>Etiqueta con fecha de elaboración pero sin fecha límite de uso.</li>
<li>Reutilizar la etiqueta de un recipiente al reponerlo con una nueva producción.</li>
<li>Letra ilegible o borrada por la humedad de la cámara.</li>
<li>Mantener la fecha original del fabricante en productos ya abiertos.</li>
<li>Plazos distintos para la misma preparación, sin un criterio escrito.</li>
</ul>
''' + ES_BOPRA.format(texto='Bopra no imprime etiquetas en esta fase: la identificación física sigue con el método que ya usa su cocina, como etiquetas manuales o impresora propia. Lo que hace es registrar cada producción con lote, fecha de elaboración, vencimiento, conservación y responsable, y llevar el historial de bajas con motivo y autoría.'),
    faq=[
        ('¿Qué datos debe tener la etiqueta de un alimento preparado?',
         'Como mínimo práctico: nombre del producto, fecha de elaboración o apertura y fecha límite de uso. Muchos servicios agregan forma de conservación, lote y responsable. Las normas de México, Colombia y Argentina exigen identificar los productos almacenados; confirme con la autoridad sanitaria local si pide campos específicos.'),
        ('¿Se acepta una etiqueta escrita a mano?',
         'En general, sí. Las normas consultadas exigen identificar los productos, no un medio de impresión determinado. La etiqueta debe ser legible, resistente a la humedad y al frío y completarse en el momento de elaborar o abrir. Verifique si la autoridad local o el manual del establecimiento fijan un formato adicional.'),
        ('¿La etiqueta interna es lo mismo que el rotulado de alimentos envasados?',
         'No. La etiqueta interna identifica preparaciones e insumos dentro de la cocina. El rotulado de alimentos envasados para la venta sigue normas propias, como el Capítulo V del Código Alimentario Argentino o la NOM-051-SCFI/SSA1-2010 en México, con exigencias como lista de ingredientes e información nutricional.'),
        ('¿Cómo definir la fecha límite de uso de la etiqueta?',
         'Use la normativa de su país como límite y deje escritos en el manual de buenas prácticas los plazos de cada preparación e insumo abierto. En Argentina, el artículo 139 del Código Alimentario fija 24 horas para platos de comida ya hechos. El responsable técnico valida los criterios según el proceso y la conservación.'),
        ('¿Bopra imprime etiquetas?',
         'No en esta fase. Bopra registra lote, fecha de elaboración, vencimiento, conservación y responsable de cada producción, permite consultar los lotes por plazo y registrar bajas con motivo. La etiqueta física sigue con el método que ya usa su cocina. La plataforma está hoy en portugués y la versión en español está en preparación.'),
    ],
    sources=[CODEX, NOM251, R2674, CAA2, CAA5],
))

FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">'
CSS_VERSION = '20261027-1'

# Textos fixos por idioma. `root` é o caminho relativo até site/ e `land`
# a landing do idioma, ambos a partir da pasta de guias daquele idioma.
L = {
    'pt': dict(
        html_lang='pt-BR', og_locale='pt_BR', dir='guias', root='../', land='../index.html',
        css='guias.css', landing_url=BASE,
        disclaimer=f'Conteúdo informativo. Não substitui a avaliação de um profissional habilitado nem a legislação vigente. Recomendamos validar as orientações com o responsável técnico da sua unidade. Atualizado em {DATE_BR}.',
        skip='Pular para o conteúdo', home_label='Bopra, página inicial', nav_label='Navegação dos guias',
        nav='<a href="index.html">Guias</a><a class="hide-sm" href="../index.html#planos">Planos</a><a class="header-cta" href="../index.html#contato">Solicitar acesso</a>',
        foot='<p>Segurança alimentar, com contexto.<br>© 2026 Bopra. Produto em desenvolvimento.</p>',
        foot_nav_label='Navegação do rodapé',
        foot_nav='<a href="index.html">Guias</a><a href="../index.html#plataforma">Plataforma</a><a href="../index.html#planos">Planos</a><a href="../index.html#contato">Contato</a><a href="../portal/index.html">Área do cliente</a><a href="../es/guias/index.html" hreflang="es" lang="es">Guías en español</a>',
        cta='<aside class="cta-box" aria-labelledby="cta-titulo"><h2 id="cta-titulo">Organize esses registros no Bopra</h2><p>Visitas, não conformidades, temperaturas, validades e lotes no mesmo contexto, por unidade. 14 dias de avaliação por organização.</p><div class="cta-actions"><a class="cta-primary" href="../index.html#planos">Conhecer os planos</a><a class="cta-secondary" href="../index.html#contato">Falar com a equipe</a></div></aside>\n',
        crumb_label='Você está em', guides='Guias', published='Publicado em', updated='Atualizado em',
        answer='Resposta rápida', faq='Perguntas frequentes', sources='Fontes',
        sources_note='Confira sempre o texto oficial vigente e eventuais atualizações das normas citadas.',
        related='Leia também', read='Ler o guia →', other_label='Leer en español', other_hreflang='es', other_lang='es',
        idx_title='Guias de boas práticas em segurança alimentar | Bopra',
        idx_desc='Guias práticos sobre RDC 216/2004 e RDC 275/2002: validade de manipulados, temperatura de geladeira, etiquetas e checklist de boas práticas.',
        idx_eyebrow='Conteúdo técnico', idx_h1='Guias de boas práticas',
        idx_lede='Guias objetivos para nutricionistas responsáveis técnicas, consultorias e serviços de alimentação organizarem a rotina de segurança alimentar com base na RDC 216/2004, na RDC 275/2002 e nas normas locais.',
    ),
    'es': dict(
        html_lang='es', og_locale='es_LA', dir='es/guias', root='../../', land='../index.html',
        css='../../guias/guias.css', landing_url=BASE + 'es/',
        disclaimer=f'Contenido informativo. No sustituye la evaluación de un profesional calificado ni la normativa vigente de su país. Recomendamos validar estas orientaciones con el responsable técnico o profesional competente de su establecimiento. Actualizado el {DATE_BR}.',
        skip='Saltar al contenido', home_label='Bopra en español, página inicial', nav_label='Navegación de las guías',
        nav='<a href="index.html">Guías</a><a class="header-cta" href="../index.html">Acceso anticipado</a>',
        foot='<p>Seguridad alimentaria, con contexto.<br>© 2026 Bopra. Producto en desarrollo; en español, en acceso anticipado.</p>',
        foot_nav_label='Navegación del pie de página',
        foot_nav='<a href="index.html">Guías</a><a href="../index.html">Bopra en español</a><a href="../../guias/index.html" hreflang="pt-BR" lang="pt-BR">Guias em português</a>',
        cta='<aside class="cta-box" aria-labelledby="cta-titulo"><h2 id="cta-titulo">Bopra en español: acceso anticipado</h2><p>Visitas, no conformidades, temperaturas, vencimientos y lotes en un mismo lugar, por local. Hoy la plataforma está en portugués; la versión en español está en preparación.</p><div class="cta-actions"><a class="cta-primary" href="../index.html">Conocer Bopra en español</a></div></aside>\n',
        crumb_label='Usted está en', guides='Guías', published='Publicado el', updated='Actualizado el',
        answer='Respuesta rápida', faq='Preguntas frecuentes', sources='Fuentes',
        sources_note='Consulte siempre el texto oficial vigente y sus actualizaciones, y confirme con la autoridad sanitaria de su país o jurisdicción.',
        related='Lea también', read='Leer la guía →', other_label='Ler em português', other_hreflang='pt-BR', other_lang='pt-BR',
        idx_title='Guías de buenas prácticas en inocuidad alimentaria | Bopra',
        idx_desc='Guías de BPM para servicios de alimentos: vencimientos, temperatura de refrigeradores, etiquetas y checklist según México, Colombia y Argentina.',
        idx_eyebrow='Contenido técnico', idx_h1='Guías de buenas prácticas',
        idx_lede='Guías directas para nutricionistas, responsables técnicos, consultorías y servicios de alimentos de Latinoamérica, con base en el Codex Alimentarius y en la normativa de México, Colombia y Argentina.',
    ),
}


def page_url(lang, slug=None):
    return BASE + L[lang]['dir'] + '/' + (slug + '.html' if slug else '')


def other_href(lang, slug=None):
    """Caminho relativo da página equivalente no outro idioma."""
    target = '../../guias/' if lang == 'es' else '../es/guias/'
    return target + (slug + '.html' if slug else 'index.html')


def head(lang, title, desc, og_type, url, alternates):
    t = L[lang]
    links = f'<link rel="canonical" href="{url}">\n'
    if alternates:
        links += (f'<link rel="alternate" hreflang="pt-BR" href="{alternates["pt"]}">\n'
                  f'<link rel="alternate" hreflang="es" href="{alternates["es"]}">\n'
                  f'<link rel="alternate" hreflang="x-default" href="{alternates["pt"]}">\n')
    other_locale = L['es' if lang == 'pt' else 'pt']['og_locale']
    return f"""<!doctype html>
<html lang="{t['html_lang']}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b6b4c">
<meta name="robots" content="noindex,follow">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
{links}<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:type" content="{og_type}">
<meta property="og:url" content="{url}">
<meta property="og:locale" content="{t['og_locale']}">
""" + (f'<meta property="og:locale:alternate" content="{other_locale}">\n' if alternates else '') + f"""<meta property="og:site_name" content="Bopra">
<link rel="icon" href="{t['root']}brand/bopra-mark.svg" type="image/svg+xml">
<link rel="manifest" href="{t['root']}site.webmanifest">
{FONTS}
<link rel="stylesheet" href="{t['css']}?v={CSS_VERSION}">
"""


def header(lang):
    t = L[lang]
    return (f'<a class="skip-link" href="#conteudo">{t["skip"]}</a>\n'
            f'<header class="guide-header"><div class="wrap"><a class="brand" href="{t["land"]}" aria-label="{t["home_label"]}"><img src="{t["root"]}brand/bopra-mark.png" alt="" width="32" height="32"><span>bopra<span class="brand-dot">.</span></span></a><nav class="header-links" aria-label="{t["nav_label"]}">{t["nav"]}</nav></div></header>\n')


def footer(lang):
    t = L[lang]
    return (f'<footer class="guide-footer"><div class="wrap"><div><a class="brand" href="{t["land"]}"><img src="{t["root"]}brand/bopra-mark.png" alt="" width="28" height="28"><span>bopra<span class="brand-dot">.</span></span></a>{t["foot"]}</div>'
            f'<nav aria-label="{t["foot_nav_label"]}">{t["foot_nav"]}</nav></div></footer>\n')


def lang_switch(lang, slug=None):
    t = L[lang]
    return (f'<p class="lang-switch"><a href="{other_href(lang, slug)}" hreflang="{t["other_hreflang"]}" lang="{t["other_lang"]}">{t["other_label"]}</a></p>\n')


def jsonld(obj):
    s = json.dumps(obj, ensure_ascii=False, indent=1).replace('</', '<\\/')
    return f'<script type="application/ld+json">\n{s}\n</script>\n'


def words(t):
    return len(t.split())


def br_date(iso):
    y, m, d = iso.split('-')
    return f'{d}/{m}/{y}'


def by_slug(lang, slug):
    found = [g for g in GUIDES if g['lang'] == lang and g['slug'] == slug]
    assert len(found) == 1, (lang, slug)
    return found[0]


# Links internos usam o endereço da pasta, igual à canônica (`../` e não
# `../index.html`): o buscador vê um endereço só por página. O portal fica de fora.
DIR_INDEX = re.compile(r'href="((?:\.\./)*(?:(?!portal/)[a-z-]+/)*)index\.html([#?][^"]*)?"')


def folder_links(page):
    return DIR_INDEX.sub(lambda m: f'href="{m.group(1) or "./"}{m.group(2) or ""}"', page)


def write(lang, name, page):
    page = folder_links(page)
    out = SITE / L[lang]['dir']
    out.mkdir(parents=True, exist_ok=True)
    (out / name).write_text(page, encoding='utf-8')


def build_guide(g):
    lang, t = g['lang'], L[g['lang']]
    url = page_url(lang, g['slug'])
    assert len(g['title']) <= 60, g['title']
    assert len(g['desc']) <= 155, (len(g['desc']), g['desc'])
    assert 40 <= words(g['answer']) <= 60, ('answer', words(g['answer']), g['slug'])
    for q, a in g['faq']:
        assert 40 <= words(a) <= 60, ('faq', words(a), q)
    alternates = None
    if g.get('pair'):
        other_lang = 'es' if lang == 'pt' else 'pt'
        pair = by_slug(other_lang, g['pair'])
        assert pair.get('pair') == g['slug'], ('par assimétrico', g['slug'])
        alternates = {lang: url, other_lang: page_url(other_lang, pair['slug'])}
    published = g.get('published', PUBLISHED if lang == 'pt' else DATE)
    graph = [
        {'@type': 'Article', '@id': url + '#artigo', 'headline': g['h1'], 'description': g['desc'],
         'inLanguage': t['html_lang'], 'datePublished': published, 'dateModified': DATE,
         'author': author_jsonld(lang), 'publisher': PUBLISHER,
         'mainEntityOfPage': url, 'image': BASE + 'brand/bopra-app-icon.png'},
        {'@type': 'FAQPage', '@id': url + '#perguntas', 'inLanguage': t['html_lang'],
         'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in g['faq']]},
        {'@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': 1, 'name': 'Bopra', 'item': t['landing_url']},
            {'@type': 'ListItem', 'position': 2, 'name': t['guides'], 'item': page_url(lang)},
            {'@type': 'ListItem', 'position': 3, 'name': g['h1'], 'item': url}]},
    ]
    faq_html = ''.join(f'<details><summary>{e(q)}</summary><p>{e(a)}</p></details>\n' for q, a in g['faq'])
    src_html = ''.join(f'<li><a href="{u}" rel="noopener">{e(s)}</a></li>\n' for s, u in g['sources'])
    related = ''.join(f'<li><a href="{o["slug"]}.html">{e(o["h1"])}</a></li>' for o in GUIDES if o is not g and o['lang'] == lang)
    dates = f'<span>{t["published"]} <time datetime="{published}">{br_date(published)}</time></span>'
    if published != DATE:
        dates += f'<span>{t["updated"]} <time datetime="{DATE}">{DATE_BR}</time></span>'
    page = head(lang, g['title'], g['desc'], 'article', url, alternates) + jsonld({'@context': 'https://schema.org', '@graph': graph}) + '</head>\n<body>\n' + header(lang) + f"""<main id="conteudo">
<article class="article-wrap">
<ol class="breadcrumb" aria-label="{t['crumb_label']}"><li><a href="{t['land']}">Bopra</a></li><li><a href="index.html">{t['guides']}</a></li><li aria-current="page">{e(g['eyebrow'])}</li></ol>
{lang_switch(lang, g['pair']) if alternates else ''}<header class="article-head">
<span class="eyebrow">{e(g['eyebrow'])}</span>
<h1>{e(g['h1'])}</h1>
<p class="lede">{e(g['lede'])}</p>
<p class="byline"><span>{e(byline(lang))}</span>{dates}</p>
<p class="disclaimer">{e(t['disclaimer'])}</p>
</header>
<div class="article-body">
<section class="answer-box" aria-labelledby="resposta-rapida"><h2 id="resposta-rapida">{t['answer']}</h2><p>{e(g['answer'])}</p></section>
{g['body'].strip()}

<h2 id="perguntas-frequentes">{t['faq']}</h2>
<div class="faq">
{faq_html}</div>

<h2 id="fontes">{t['sources']}</h2>
<ul class="sources">
{src_html}</ul>
<p class="disclaimer">{e(t['sources_note'])}</p>

{t['cta']}
<h2>{t['related']}</h2>
<ul>{related}</ul>
</div>
</article>
</main>
""" + footer(lang) + '</body>\n</html>\n'
    write(lang, g['slug'] + '.html', page)


def build_index(lang):
    t = L[lang]
    guides = [g for g in GUIDES if g['lang'] == lang]
    title, desc = t['idx_title'], t['idx_desc']
    assert len(title) <= 60 and len(desc) <= 155, (len(title), len(desc))
    url = page_url(lang)
    other_lang = 'es' if lang == 'pt' else 'pt'
    alternates = {lang: url, other_lang: page_url(other_lang)}
    graph = [
        {'@type': 'CollectionPage', '@id': url, 'name': t['idx_h1'], 'description': desc,
         'inLanguage': t['html_lang'], 'datePublished': PUBLISHED if lang == 'pt' else DATE, 'dateModified': DATE,
         'author': author_jsonld(lang), 'publisher': PUBLISHER,
         'mainEntity': {'@type': 'ItemList', 'itemListElement': [
             {'@type': 'ListItem', 'position': i + 1, 'url': page_url(lang, g['slug']), 'name': g['h1']}
             for i, g in enumerate(guides)]}},
        {'@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': 1, 'name': 'Bopra', 'item': t['landing_url']},
            {'@type': 'ListItem', 'position': 2, 'name': t['guides'], 'item': url}]},
    ]
    cards = ''.join(f'<li><a class="guide-card" href="{g["slug"]}.html"><span class="eyebrow">{e(g["eyebrow"])}</span><h2>{e(g["h1"])}</h2><p>{e(g["card"])}</p><span class="more" aria-hidden="true">{t["read"]}</span></a></li>\n' for g in guides)
    page = head(lang, title, desc, 'website', url, alternates) + jsonld({'@context': 'https://schema.org', '@graph': graph}) + '</head>\n<body>\n' + header(lang) + f"""<main id="conteudo">
<div class="article-wrap">
<ol class="breadcrumb" aria-label="{t['crumb_label']}"><li><a href="{t['land']}">Bopra</a></li><li aria-current="page">{t['guides']}</li></ol>
{lang_switch(lang)}<header class="article-head">
<span class="eyebrow">{t['idx_eyebrow']}</span>
<h1>{t['idx_h1']}</h1>
<p class="lede">{e(t['idx_lede'])}</p>
<p class="byline"><span>{e(byline(lang))}</span></p>
<p class="disclaimer">{e(t['disclaimer'])}</p>
</header>
<ul class="guide-list">
{cards}</ul>
{t['cta']}</div>
</main>
""" + footer(lang) + '</body>\n</html>\n'
    write(lang, 'index.html', page)


for g in GUIDES:
    build_guide(g)
for lang in L:
    build_index(lang)
print('ok')
