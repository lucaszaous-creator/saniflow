#!/usr/bin/env python3
"""Gera site/guias/*.html. O FAQ visível e o JSON-LD saem da mesma lista,
por isso edite o conteúdo aqui e rode `python3 ferramentas/gerar-guias.py`."""
import html, json, os, re
from pathlib import Path

OUT = str(Path(__file__).resolve().parent.parent / 'site' / 'guias')
BASE = 'https://bopra.example/'
DATE = '2026-10-26'
e = html.escape

S216 = ('RDC nº 216/2004 (Anvisa) — Regulamento Técnico de Boas Práticas para Serviços de Alimentação, texto publicado na Biblioteca Virtual em Saúde do Ministério da Saúde',
        'https://bvsms.saude.gov.br/bvs/saudelegis/anvisa/2004/res0216_15_09_2004.html')
S275 = ('RDC nº 275/2002 (Anvisa) — Procedimentos Operacionais Padronizados e Lista de Verificação das Boas Práticas de Fabricação, texto publicado na Biblioteca Virtual em Saúde do Ministério da Saúde',
        'https://bvsms.saude.gov.br/bvs/saudelegis/anvisa/2002/rdc0275_21_10_2002.html')
SANV = ('Anvisa — Alimentos (gov.br): legislação e orientações vigentes', 'https://www.gov.br/anvisa/pt-br/assuntos/alimentos')
SCVS = ('Centro de Vigilância Sanitária do Estado de São Paulo — Portaria CVS 5/2013 (Regulamento Técnico de Boas Práticas para estabelecimentos comerciais de alimentos e serviços de alimentação), na seção de legislação do CVS',
        'https://cvs.saude.sp.gov.br/')

DISCLAIMER = 'Conteúdo informativo. Não substitui a avaliação do responsável técnico nem a legislação vigente. Atualizado em 26/10/2026.'
BYLINE = 'Equipe Bopra · revisão técnica por nutricionista responsável técnica'

GUIDES = []

GUIDES.append(dict(
    slug='controle-de-validade-alimentos-manipulados',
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

FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">'


def head(title, desc, og_type):
    return f'''<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b6b4c">
<meta name="robots" content="noindex,follow">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:type" content="{og_type}">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="Bopra">
<link rel="icon" href="../brand/bopra-mark.svg" type="image/svg+xml">
<link rel="manifest" href="../site.webmanifest">
{FONTS}
<link rel="stylesheet" href="guias.css?v=20261026-1">
'''


HEADER = '''<a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
<header class="guide-header"><div class="wrap"><a class="brand" href="../index.html" aria-label="Bopra, página inicial"><img src="../brand/bopra-mark.png" alt="" width="32" height="32"><span>bopra<span class="brand-dot">.</span></span></a><nav class="header-links" aria-label="Navegação dos guias"><a href="index.html">Guias</a><a class="hide-sm" href="../index.html#planos">Planos</a><a class="header-cta" href="../index.html#contato">Solicitar acesso</a></nav></div></header>
'''

FOOTER = '''<footer class="guide-footer"><div class="wrap"><div><a class="brand" href="../index.html"><img src="../brand/bopra-mark.png" alt="" width="28" height="28"><span>bopra<span class="brand-dot">.</span></span></a><p>Segurança alimentar, com contexto.<br>© 2026 Bopra. Produto em desenvolvimento.</p></div><nav aria-label="Navegação do rodapé"><a href="index.html">Guias</a><a href="../index.html#plataforma">Plataforma</a><a href="../index.html#planos">Planos</a><a href="../index.html#contato">Contato</a><a href="../portal/index.html">Área do cliente</a></nav></div></footer>
'''

CTA = '''<aside class="cta-box" aria-labelledby="cta-titulo"><h2 id="cta-titulo">Organize esses registros no Bopra</h2><p>Visitas, não conformidades, temperaturas, validades e lotes no mesmo contexto, por unidade. 14 dias de avaliação por organização.</p><div class="cta-actions"><a class="cta-primary" href="../index.html#planos">Conhecer os planos</a><a class="cta-secondary" href="../index.html#contato">Falar com a equipe</a></div></aside>
'''

PUBLISHER = {'@type': 'Organization', 'name': 'Bopra', 'url': BASE,
             'logo': {'@type': 'ImageObject', 'url': BASE + 'brand/bopra-app-icon.png'}}


def jsonld(obj):
    s = json.dumps(obj, ensure_ascii=False, indent=1).replace('</', '<\\/')
    return f'<script type="application/ld+json">\n{s}\n</script>\n'


def words(t):
    return len(t.split())


def build_guide(g):
    url = BASE + 'guias/' + g['slug'] + '.html'
    assert len(g['title']) <= 60, g['title']
    assert len(g['desc']) <= 155, (len(g['desc']), g['desc'])
    assert 40 <= words(g['answer']) <= 60, ('answer', words(g['answer']), g['slug'])
    for q, a in g['faq']:
        assert 40 <= words(a) <= 60, ('faq', words(a), q)
    graph = [
        {'@type': 'Article', '@id': url + '#artigo', 'headline': g['h1'], 'description': g['desc'],
         'inLanguage': 'pt-BR', 'datePublished': DATE, 'dateModified': DATE,
         'author': {'@type': 'Organization', 'name': 'Bopra'}, 'publisher': PUBLISHER,
         'mainEntityOfPage': url, 'image': BASE + 'brand/bopra-app-icon.png'},
        {'@type': 'FAQPage', '@id': url + '#perguntas', 'inLanguage': 'pt-BR',
         'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in g['faq']]},
        {'@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': 1, 'name': 'Bopra', 'item': BASE},
            {'@type': 'ListItem', 'position': 2, 'name': 'Guias', 'item': BASE + 'guias/'},
            {'@type': 'ListItem', 'position': 3, 'name': g['h1'], 'item': url}]},
    ]
    faq_html = ''.join(f'<details><summary>{e(q)}</summary><p>{e(a)}</p></details>\n' for q, a in g['faq'])
    src_html = ''.join(f'<li><a href="{u}" rel="noopener">{e(t)}</a></li>\n' for t, u in g['sources'])
    related = ''.join(f'<li><a href="{o["slug"]}.html">{e(o["h1"])}</a></li>' for o in GUIDES if o is not g)
    page = head(g['title'], g['desc'], 'article') + jsonld({'@context': 'https://schema.org', '@graph': graph}) + '</head>\n<body>\n' + HEADER + f'''<main id="conteudo">
<article class="article-wrap">
<ol class="breadcrumb" aria-label="Você está em"><li><a href="../index.html">Bopra</a></li><li><a href="index.html">Guias</a></li><li aria-current="page">{e(g['eyebrow'])}</li></ol>
<header class="article-head">
<span class="eyebrow">{e(g['eyebrow'])}</span>
<h1>{e(g['h1'])}</h1>
<p class="lede">{e(g['lede'])}</p>
<p class="byline"><span>{e(BYLINE)}</span><span>Publicado em <time datetime="{DATE}">26/10/2026</time></span></p>
<p class="disclaimer">{e(DISCLAIMER)}</p>
</header>
<div class="article-body">
<section class="answer-box" aria-labelledby="resposta-rapida"><h2 id="resposta-rapida">Resposta rápida</h2><p>{e(g['answer'])}</p></section>
{g['body'].strip()}

<h2 id="perguntas-frequentes">Perguntas frequentes</h2>
<div class="faq">
{faq_html}</div>

<h2 id="fontes">Fontes</h2>
<ul class="sources">
{src_html}</ul>
<p class="disclaimer">Confira sempre o texto oficial vigente e eventuais atualizações das normas citadas.</p>

{CTA}
<h2>Leia também</h2>
<ul>{related}</ul>
</div>
</article>
</main>
''' + FOOTER + '</body>\n</html>\n'
    with open(os.path.join(OUT, g['slug'] + '.html'), 'w', encoding='utf-8') as f:
        f.write(page)


def build_index():
    title = 'Guias de boas práticas em segurança alimentar | Bopra'
    desc = 'Guias práticos sobre RDC 216/2004 e RDC 275/2002: validade de manipulados, temperatura de geladeira, etiquetas e checklist de boas práticas.'
    assert len(title) <= 60 and len(desc) <= 155, (len(title), len(desc))
    url = BASE + 'guias/'
    graph = [
        {'@type': 'CollectionPage', '@id': url, 'name': 'Guias de boas práticas', 'description': desc,
         'inLanguage': 'pt-BR', 'datePublished': DATE, 'dateModified': DATE, 'publisher': PUBLISHER,
         'mainEntity': {'@type': 'ItemList', 'itemListElement': [
             {'@type': 'ListItem', 'position': i + 1, 'url': BASE + 'guias/' + g['slug'] + '.html', 'name': g['h1']}
             for i, g in enumerate(GUIDES)]}},
        {'@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': 1, 'name': 'Bopra', 'item': BASE},
            {'@type': 'ListItem', 'position': 2, 'name': 'Guias', 'item': url}]},
    ]
    cards = ''.join(f'<li><a class="guide-card" href="{g["slug"]}.html"><span class="eyebrow">{e(g["eyebrow"])}</span><h2>{e(g["h1"])}</h2><p>{e(g["card"])}</p><span class="more" aria-hidden="true">Ler o guia →</span></a></li>\n' for g in GUIDES)
    page = head(title, desc, 'website') + jsonld({'@context': 'https://schema.org', '@graph': graph}) + '</head>\n<body>\n' + HEADER + f'''<main id="conteudo">
<div class="article-wrap">
<ol class="breadcrumb" aria-label="Você está em"><li><a href="../index.html">Bopra</a></li><li aria-current="page">Guias</li></ol>
<header class="article-head">
<span class="eyebrow">Conteúdo técnico</span>
<h1>Guias de boas práticas</h1>
<p class="lede">Guias objetivos para nutricionistas responsáveis técnicas, consultorias e serviços de alimentação organizarem a rotina de segurança alimentar com base na RDC 216/2004, na RDC 275/2002 e nas normas locais.</p>
<p class="byline"><span>{e(BYLINE)}</span></p>
<p class="disclaimer">{e(DISCLAIMER)}</p>
</header>
<ul class="guide-list">
{cards}</ul>
{CTA}</div>
</main>
''' + FOOTER + '</body>\n</html>\n'
    with open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(page)


os.makedirs(OUT, exist_ok=True)
for g in GUIDES:
    build_guide(g)
build_index()
print('ok')
