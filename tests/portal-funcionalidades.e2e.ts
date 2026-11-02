import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';

// Cada funcionalidade do portal do começo ao fim, como a RT usaria. O e2e toca
// e preenche pelo papel e pelo nome exato e confere o resultado na tela; o Jev
// confere a tela que se abriu (agir pelo Jev falhava quando ele não achava o
// botão, como na main de 02/11). Complementa portal-areas.e2e.ts (a ação
// principal de cada área) com os desdobramentos: roteiro da visita, ciclo da
// não conformidade até a eficácia, ação corretiva de temperatura, edição,
// filtros, exportação, baixa de lote, documentos, insumos, membros e plano.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev opera o portal' } : {}) };

// Os dois alvos dividem um servidor: o nome de cada registro leva o alvo.
const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';
const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
const curta = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });

// Com várias unidades na mesma rodada, o equipamento vai para a unidade de
// teste, escolhida pelo nome (o rótulo traz também a cidade).
async function escolherUnidadeDeTeste(browser: any, dialogo: any) {
  const rotulo = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
  if (rotulo) await dialogo.getByRole('combobox', 'Unidade').selectOption(rotulo);
}
async function novoEquipamento(screen: any, browser: any, nome: string, minimo: string, maximo: string) {
  await screen.getByRole('button', 'Cadastrar equipamento').tap();
  const dialogo = screen.getByRole('dialog', 'Cadastrar equipamento');
  await escolherUnidadeDeTeste(browser, dialogo);
  await dialogo.getByRole('textbox', 'Nome').fill(nome);
  await dialogo.getByRole('spinbutton', 'Mínimo (°C)').fill(minimo);
  await dialogo.getByRole('spinbutton', 'Máximo (°C)').fill(maximo);
  await dialogo.getByRole('checkbox', 'Manhã').check();
  await dialogo.getByRole('button', 'Salvar equipamento').tap();
  await expect(dialogo).toBeHidden();
}
async function novaMedicao(screen: any, opcao: string, valor: string) {
  await screen.getByRole('button', 'Nova medição').tap();
  const leitura = screen.getByRole('dialog', 'Registrar medição');
  await leitura.getByRole('combobox', 'Equipamento').selectOption(opcao);
  await leitura.getByRole('spinbutton', 'Temperatura (°C)').fill(valor);
  await leitura.getByRole('button', 'Salvar medição').tap();
  await expect(leitura).toBeHidden();
}

describe('funcionalidades do portal', { tags: ['portal', 'funcionalidades'], session: 'rt' }, () => {
  test('Rotinas: inicia o check-in, abre a visita e responde um item do roteiro', async ({ app, screen }) => {
    await app.open('/portal/#routines');
    await screen.getByRole('button', 'Novo check-in').tap();
    await screen.getByRole('dialog', 'Registrar início de check-in').getByRole('button', 'Iniciar check-in').tap();
    const nova = screen.getByRole('row').filter({ hasText: '0 respostas registradas' }).first();
    await expect(nova).toBeVisible();

    // No celular a tabela rola para o lado e o Jev não confirmava a linha: o botão é o da própria linha.
    await nova.getByRole('button', 'Abrir visita →').tap();
    await expect(screen.getByRole('dialog', 'Boas práticas · RDC 216/2004')).toContainText('48 itens pendentes');
    await screen.getByRole('button', 'Preencher ou corrigir item').tap();
    const item = screen.getByRole('dialog', 'Responder item do checklist');
    await expect(item.getByRole('combobox', 'Item do roteiro')).toHaveValue('rdc216-01');
    await item.getByRole('combobox', 'Resultado').selectOption('Não conforme');
    await item.getByRole('textbox', 'Observação').fill('Infiltração no teto da área de preparo');
    await item.getByRole('button', 'Salvar resposta').tap();
    await expect(item).toBeHidden();
    await app.open('/portal/#routines');
    await expect(screen.getByRole('row').filter({ hasText: '1 respostas registradas' }).first()).toBeVisible();
  });

  test('Não conformidade: da ocorrência à ação corretiva, execução e eficácia verificada', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#issues');
    const achado = `Termômetro sem calibração ${await alvo(browser)} ${Date.now() % 10000}`;
    await screen.getByRole('button', 'Registrar ocorrência').tap();
    const nc = screen.getByRole('dialog', 'Registrar não conformidade');
    await nc.getByRole('textbox', 'Descrição do achado').fill(achado);
    await nc.getByRole('combobox', 'Seção').selectOption('Temperaturas');
    await nc.getByRole('combobox', 'Severidade').selectOption('Alta');
    await nc.getByRole('textbox', 'Prazo para correção').fill(daqui(5));
    await nc.getByRole('button', 'Registrar ocorrência').tap();
    await expect(nc).toBeHidden();
    await expect(screen.getByRole('main').getByText(achado).first()).toBeVisible();

    // 1. Definir a ação, pelo botão do cartão da ocorrência.
    const cartao = screen.getByRole('article').filter({ hasText: achado });
    await cartao.scrollIntoView();
    await cartao.getByRole('button', 'Acompanhar plano →').tap();
    const definir = screen.getByRole('dialog', 'Definir ação corretiva');
    await expect(definir).toBeVisible();
    await agent.assert('a janela "Definir ação corretiva" está aberta na tela', { vision: 'only' });
    await definir.getByRole('textbox', 'Ação necessária').fill('Calibrar o termômetro em laboratório credenciado');
    await definir.getByRole('textbox', 'Responsável pela execução').fill('Equipe de manutenção');
    await definir.getByRole('button', 'Iniciar ação').tap();
    await expect(definir).toBeHidden();

    // 2. Execução e 3. verificação, pelo Plano de ação.
    await app.open('/portal/#actions');
    const linha = () => screen.getByRole('row').filter({ hasText: achado }).first();
    await expect(linha()).toContainText('Calibrar o termômetro em laboratório credenciado');
    await expect(linha()).toContainText(/andamento/i);
    await linha().getByRole('button', 'Atualizar →').tap();
    const execucao = screen.getByRole('dialog', 'Registrar execução');
    await execucao.getByRole('textbox', 'O que foi feito?').fill('Termômetro calibrado; certificado arquivado');
    await execucao.getByRole('button', 'Enviar para verificação').tap();
    await expect(execucao).toBeHidden();
    await expect(linha()).toContainText(/verificação/i);

    await linha().getByRole('button', 'Atualizar →').tap();
    const verificar = screen.getByRole('dialog', 'Verificar eficácia');
    await verificar.getByRole('combobox', 'Resultado').selectOption('Eficaz · concluir ocorrência');
    await verificar.getByRole('textbox').last().fill('Leitura conferida com termômetro padrão: diferença de 0,2 °C');
    await verificar.getByRole('button', 'Registrar verificação').tap();
    await expect(verificar).toBeHidden();
    await expect(linha()).toContainText(/Concluída/i);
  });

  test('Temperaturas: edita a faixa, registra a ação corretiva, filtra e exporta o recorte', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#temperatures');
    const nome = `Câmara de carnes ${await alvo(browser)} ${Date.now() % 10000}`;
    await novoEquipamento(screen, browser, nome, '0', '4');

    // Editar a faixa: vale para as próximas medições.
    // O botão de edição fica no cartão do equipamento, logo abaixo do nome.
    await browser.evaluate((n) => {
      const titulo = [...document.querySelectorAll('main h3')].find((h) => h.textContent?.trim() === n);
      (titulo?.parentElement?.querySelector('button') as HTMLElement | null)?.click();
    }, nome);
    const edicao = screen.getByRole('dialog', 'Editar equipamento');
    await expect(edicao.getByRole('textbox', 'Nome')).toHaveValue(nome);
    await edicao.getByRole('spinbutton', 'Máximo (°C)').fill('3');
    await edicao.getByRole('button', 'Salvar equipamento').tap();
    await expect(edicao).toBeHidden();

    await novaMedicao(screen, `${nome} · 0 a 3 °C · Cozinha local de teste`, '2.5');
    await novaMedicao(screen, `${nome} · 0 a 3 °C · Cozinha local de teste`, '6.4');
    const linhas = screen.getByRole('row').filter({ hasText: nome });
    await expect(linhas.filter({ hasText: '6,4' }).first()).toContainText(/fora|acompanhar|sem ação/i);

    // Ação corretiva da leitura fora da faixa.
    await linhas.filter({ hasText: '6,4' }).first().getByRole('button', 'Registrar ação').tap();
    const acao = screen.getByRole('dialog', 'Registrar ação corretiva');
    await acao.getByRole('textbox', 'O que foi feito?').fill('Porta da câmara ajustada; produtos transferidos e nova leitura agendada');
    await acao.getByRole('button', 'Registrar ação').tap();
    await expect(acao).toBeHidden();
    await expect(linhas.filter({ hasText: '6,4' }).first()).not.toContainText(/sem ação/i);

    // Filtro por resultado e exportação do recorte filtrado.
    await screen.getByRole('combobox', 'Resultado').selectOption('Fora da faixa');
    await expect(linhas.filter({ hasText: '6,4' }).first()).toBeVisible();
    await expect(linhas.filter({ hasText: '2,5' })).toHaveCount(0);
    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Exportar este recorte').tap());
    const csv = await readFile(arquivo.absolutePath, 'utf8');
    expect(csv).toContain(nome);
    expect(csv.split('\n').filter((l) => l.includes(nome)).every((l) => !/\b2[,.]5\b/.test(l))).toBe(true);
    await screen.getByRole('button', 'Limpar filtros').tap();
    await expect(linhas.filter({ hasText: '2,5' }).first()).toBeVisible();
  });

  test('Validades: registra o lote com conservação e quantidade e dá baixa com motivo', async ({ app, screen }) => {
    await app.open('/portal/#lots');
    const validade = daqui(30);
    await screen.getByRole('button', 'Novo lote').tap();
    const dialogo = screen.getByRole('dialog', 'Registrar lote de produção');
    await dialogo.getByRole('combobox', 'Conservação').selectOption('Congelado');
    await dialogo.getByRole('spinbutton', 'Quantidade total do lote').fill('12');
    await dialogo.getByRole('combobox', 'Medida do lote').selectOption('Porções');
    await dialogo.getByRole('textbox', 'Data de preparo').fill(daqui(0));
    await dialogo.getByRole('textbox', 'Validade').fill(validade);
    await dialogo.getByRole('button', 'Salvar lote').tap();
    await expect(dialogo).toBeHidden();
    const lote = screen.getByRole('row').filter({ hasText: 'Arroz cozido' }).filter({ hasText: curta(validade) }).filter({ hasText: 'No prazo' }).first();
    await expect(lote).toBeVisible();
    const codigo = (await lote.getByRole('cell').first().textContent())!.trim();

    await lote.getByRole('button', 'Dar baixa →').tap();
    const baixa = screen.getByRole('dialog', 'Registrar baixa de lote');
    await expect(baixa).toContainText(codigo);
    await baixa.getByRole('combobox', 'Motivo').selectOption({ index: 1 });
    await baixa.getByRole('textbox', 'Observação').fill('Descarte preventivo após queda de energia');
    await baixa.getByRole('button', 'Registrar motivo').tap();
    await expect(baixa).toBeHidden();
    await expect(screen.getByRole('row').filter({ hasText: codigo }).first()).toContainText('Baixado');
  });

  test('Documentos: cadastra, filtra checklists, abre os detalhes e prepara o pacote de consulta', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#documents');
    const titulo = `POP de recebimento ${await alvo(browser)} ${Date.now() % 10000}`;
    await screen.getByRole('button', 'Cadastrar documento').tap();
    const novo = screen.getByRole('dialog', 'Cadastrar documento');
    await novo.getByRole('textbox', 'Título').fill(titulo);
    await novo.getByRole('textbox', 'Data de emissão').fill(daqui(0));
    await novo.getByRole('button', 'Salvar documento').tap();
    await expect(novo).toBeHidden();

    await screen.getByRole('main').getByRole('button', 'Checklists').last().tap();
    await expect(screen.getByRole('main').getByText(titulo)).toHaveCount(0);
    await expect(screen.getByRole('main').getByText('Boas práticas · RDC 216/2004').first()).toBeVisible();
    // No celular o menu também fica em main: o filtro é o último botão com esse nome.
    await screen.getByRole('main').getByRole('button', 'Documentos e POPs').last().tap();
    const cartao = screen.getByRole('main').getByRole('article').filter({ hasText: titulo }).first();
    await cartao.getByRole('button', 'Detalhes →').first().tap();
    await expect(screen.getByRole('dialog', titulo)).toBeVisible();
    await screen.getByRole('dialog', titulo).getByRole('button', 'Fechar').first().tap();

    // O pacote de consulta baixa um resumo com a contagem de cada registro.
    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Preparar resumo').tap());
    expect(arquivo.suggestedFilename).toBe('bopra-resumo-operacional.csv');
    const resumo = await readFile(arquivo.absolutePath, 'utf8');
    for (const secao of ['Visitas', 'Ocorrências', 'Ações', 'Documentos']) expect(resumo).toMatch(new RegExp(`"${secao}";"\\d+"`));
    await browser.evaluate(() => document.querySelector('main h2:last-of-type')?.scrollIntoView({ block: 'center' }));
    await agent.assert('a tela mostra a seção "Pacote de consulta por período" com o botão "Preparar resumo"', { vision: 'only' });
  });

  test('Unidades: edita o cadastro e abre a unidade nas rotinas', async ({ app, screen, browser }) => {
    await app.open('/portal/#units');
    const responsavel = `Marina Lopes ${await alvo(browser)}`;
    // Na suíte completa há outras unidades: o cartão é o da unidade de teste.
    const unidade = () => screen.getByRole('main').getByRole('article').filter({ hasText: 'Cozinha local de teste' }).first();
    await unidade().getByRole('button', 'Editar cadastro').tap();
    const dialogo = screen.getByRole('dialog', 'Editar cadastro da unidade');
    await dialogo.getByRole('textbox', 'Responsável local').fill(responsavel);
    await dialogo.getByRole('textbox', 'Município').fill('São Paulo');
    await dialogo.getByRole('combobox', 'UF').selectOption('SP');
    await dialogo.getByRole('combobox', 'Segmento').selectOption('Restaurante');
    await dialogo.getByRole('button', 'Salvar unidade').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('main').getByText('São Paulo · SP').first()).toBeVisible();
    // O responsável local não aparece no cartão: confere reabrindo o cadastro.
    await unidade().getByRole('button', 'Editar cadastro').tap();
    const reaberto = screen.getByRole('dialog', 'Editar cadastro da unidade');
    await expect(reaberto.getByRole('textbox', 'Responsável local')).toHaveValue(responsavel);
    await expect(reaberto.getByRole('combobox', 'Segmento')).toHaveValue('restaurante');
    await reaberto.getByRole('button', 'Cancelar').tap();
    await unidade().getByText('Abrir unidade →').tap();
    await expect.poll(() => browser.evaluate(() => location.hash)).toBe('#routines');
    await expect(screen.getByRole('combobox', 'Unidade em foco')).not.toHaveValue('all');
    // O foco fica guardado na sessão: volta para todas as unidades, senão as
    // opções de equipamento dos próximos testes perdem o nome da unidade.
    await screen.getByRole('combobox', 'Unidade em foco').selectOption('Todas as unidades autorizadas');
    await expect(screen.getByRole('combobox', 'Unidade em foco')).toHaveValue('all');
  });

  test('Fichas técnicas: cadastra um insumo com preço e alergênico; produto sem ficha avisa', async ({ app, screen, browser }) => {
    await app.open('/portal/#products');
    const insumo = `Farinha de trigo ${await alvo(browser)} ${Date.now() % 10000}`;
    await screen.getByRole('button', 'Cadastrar insumo').tap();
    const dialogo = screen.getByRole('dialog', 'Cadastrar insumo');
    await dialogo.getByRole('textbox', 'Nome do insumo').fill(insumo);
    await dialogo.getByRole('spinbutton', 'Preço pago (R$)').fill('6.90');
    await dialogo.getByRole('spinbutton', 'Quantidade comprada').fill('1');
    await dialogo.getByRole('combobox', 'Unidade de compra').selectOption('Quilo (kg)');
    await dialogo.getByRole('textbox', 'Alergênicos (códigos separados por vírgula)').fill('TRIGO');
    await dialogo.getByRole('button', 'Salvar e sincronizar').tap();
    await expect(dialogo).toBeHidden();
    const linha = screen.getByRole('row').filter({ hasText: insumo }).first();
    await expect(linha).toBeVisible();
    await expect(linha).toContainText('6,90');
    await expect(linha).toContainText(/trigo/i);
    await screen.getByRole('main').getByText('Abrir ficha →').first().tap();
    // O produto da conta de teste não tem ficha técnica vinculada; o portal avisa.
    await expect(screen.getByRole('status').filter({ hasText: 'Nenhuma ficha técnica está vinculada a este produto' }).first()).toBeVisible();
  });

  test('Equipe: cadastra, muda o perfil e desativa o acesso de um membro', async ({ app, screen, browser }) => {
    await app.open('/portal/#team');
    const quem = await alvo(browser);
    const nome = `Bianca Reis ${quem} ${Date.now() % 10000}`;
    // A conta local tem limite de membros: entra no plano Rede antes.
    await app.open('/portal/index.html?plano=rede#team');
    const plano = screen.getByRole('dialog');
    const trocar = plano.getByRole('button', 'Confirmar troca simulada');
    if (await trocar.isVisible()) {
      await plano.getByRole('checkbox', { name: /ativação é simulada/ }).check();
      await trocar.tap();
    }
    await plano.getByRole('button', 'Fechar').first().tap();

    await screen.getByRole('button', 'Cadastrar membro').tap();
    const novo = screen.getByRole('dialog', 'Cadastrar membro');
    await novo.getByRole('textbox', 'Nome completo').fill(nome);
    await novo.getByRole('textbox', 'E-mail de acesso').fill(`bianca.${quem}.${Date.now()}@example.invalid`);
    await novo.getByLabel('Senha de teste · mínimo 12 caracteres').fill('Cozinha-Teste-2026');
    await novo.getByRole('checkbox', 'Cozinha local de teste').check();
    await novo.getByRole('button', 'Criar login local').tap();
    await expect(novo).toBeHidden();

    const cartao = () => screen.getByRole('main').getByRole('article').filter({ hasText: nome }).first();
    await cartao().getByRole('button', 'Editar membro').tap();
    const edicao = screen.getByRole('dialog', 'Editar membro');
    await edicao.getByRole('combobox', 'Perfil').selectOption('Nutricionista');
    await edicao.getByRole('button', 'Salvar alterações').tap();
    await expect(edicao).toBeHidden();
    await expect(cartao()).toContainText('Nutricionista');

    await cartao().getByRole('button', 'Desativar acesso').tap();
    const confirmar = screen.getByRole('dialog', 'Desativar acesso');
    await expect(confirmar).toContainText(nome);
    await confirmar.getByRole('button', 'Confirmar desativação').tap();
    await expect(confirmar).toBeHidden();
    await expect(cartao()).toContainText(/Inativ/i);
  });

  test('Agenda: o compromisso agendado passa para concluído', comJev, async ({ app, screen, agent, browser }) => {
    await app.open('/portal/#agenda');
    const descricao = `Treinamento de higienização ${await alvo(browser)} ${Date.now() % 10000}`;
    await screen.getByRole('button', 'Novo compromisso').tap();
    const dialogo = screen.getByRole('dialog', 'Adicionar compromisso');
    await dialogo.getByRole('textbox', 'Descrição').fill(descricao);
    await dialogo.getByRole('textbox', 'Data').fill(daqui(1));
    await dialogo.getByRole('textbox', 'Horário').fill('14:00');
    await dialogo.getByRole('combobox', 'Tipo').selectOption('Treinamento');
    await dialogo.getByRole('button', 'Salvar compromisso').tap();
    await expect(dialogo).toBeHidden();
    const linha = () => screen.getByRole('row').filter({ hasText: descricao }).first();
    await expect(linha()).toContainText(/Agendad|Programad/i);

    await linha().getByRole('button', 'Detalhes →').tap();
    const edicao = screen.getByRole('dialog', 'Editar compromisso');
    await expect(edicao).toBeVisible();
    await agent.assert('a janela "Editar compromisso" está aberta na tela', { vision: 'only' });
    await edicao.getByRole('combobox', 'Situação').selectOption('Concluída');
    await edicao.getByRole('button', /Salvar/).tap();
    await expect(edicao).toBeHidden();
    await expect(linha()).toContainText(/Concluíd/i);
  });

  test('Assinatura: mostra uso e limites dos três planos e troca de plano com consentimento', async ({ app, screen }) => {
    await app.open('/portal/#team');
    await screen.getByRole('button', 'Consultar plano e limites').tap();
    const dialogo = screen.getByRole('dialog', 'Assinatura');
    await expect(dialogo).toContainText(/Uso atual: \d+ unidades? e \d+ membros?/);
    for (const texto of ['Essencial', 'R$ 99,00', 'Profissional', 'R$ 249,00', 'Rede', 'R$ 599,00', 'Cancelar ao fim do período']) await expect(dialogo).toContainText(texto);

    await app.open('/portal/index.html?plano=profissional#dashboard');
    const troca = screen.getByRole('dialog');
    const confirmar = troca.getByRole('button', 'Confirmar troca simulada');
    await expect(confirmar).toBeDisabled();
    await troca.getByRole('checkbox', { name: /ativação é simulada/ }).check();
    await confirmar.tap();
    await expect(troca).toContainText('Nenhuma cobrança');
    await expect(troca).toContainText('Profissional');
  });

  test('Visão geral: a leitura fora da faixa vira pendência no painel do dia', async ({ app, screen, browser }) => {
    await app.open('/portal/#temperatures');
    const nome = `Freezer de sobremesas ${await alvo(browser)} ${Date.now() % 10000}`;
    await novoEquipamento(screen, browser, nome, '-25', '-18');
    await novaMedicao(screen, `${nome} · -25 a -18 °C · Cozinha local de teste`, '-9');
    await app.open('/portal/#dashboard');
    // No celular há cópias escondidas do texto; a pendência é a linha da tabela.
    await expect(screen.getByRole('row').filter({ hasText: nome }).filter({ hasText: 'Registrar ação' }).first()).toBeVisible();
  });
});
