# Gerenciador web Bopra

## Situação

O site não publica demonstração (decisão de 05/11/2026): quem quer ver o produto começa os 14 dias de avaliação ou agenda uma conversa. `site/portal/` é a **área do cliente**, só com conta, com 13 áreas navegáveis: visão geral, rotinas, não conformidades, plano de ação, agenda, relatórios, unidades, lotes, temperaturas, documentos, fichas técnicas, etiquetas e equipe.

O portal só abre com uma conta: `?demo=1` não muda nada no portal, e em produção o Caddy manda esse endereço para o início do site com 301. O caminho de conta real usa login por cookie `HttpOnly`, CSRF e uma API Fastify com Supabase; ele consulta dados sob RLS e limita unidades pelo vínculo ativo da conta. A interface e o endpoint versionado de alteração estão conectados para compromissos, medições com faixa cadastrada, produtos, insumos, fichas técnicas com ingredientes, lotes/etiquetas, abertura de visita, ocorrência ligada a visita existente, baixa de lote e plano corretivo associado à NC. Fichas calculam custo de receita e custo por porção a partir dos insumos sincronizados; o servidor omite custos para cliente e equipe da cozinha. Fichas e insumos entram no snapshot Android; perfis técnicos também podem cadastrar insumos e criar fichas versionadas no app, mantendo os mesmos cálculos locais. O plano passa por atribuição, registro da execução e verificação de eficácia; somente perfis técnicos podem concluir a NC. Cada alteração aceita grava evento append-only na mesma transação.

O portal já permite consultar respostas sincronizadas de cada visita, com seção, resultado, comentário, horário e quantidade de anexos. Perfis técnicos e equipe da cozinha com módulo de visitas concedido na unidade podem preencher itens pendentes e corrigir respostas de visitas em andamento; cada gravação passa pela validação de unidade, controle de versão e trilha append-only no servidor. A edição fica limitada à resposta selecionada. Consulta e download dos arquivos, anexos novos e encerramento continuam no app Android. Relatórios da conta calculam indicadores e evolução das notas a partir das visitas no intervalo filtrado e exportam o mesmo recorte em CSV; o dossiê oficial com autoria e evidências ainda depende de integração. O cadastro e a edição de unidades estão conectados à API para perfis técnicos. Convites e integração com impressoras seguem pendentes. A recuperação de senha está implementada no portal e acessível pelo Android; o envio real depende da configuração descrita em `docs/recuperacao-de-senha.md`. A demonstração permanece local e fictícia. Login e gravações reais ainda dependem de configurar e implantar Supabase, API e DNS em `app.bopra.example` e `api.bopra.example`; o contrato da migration ainda precisa ser aplicado e validado em staging e produção.

## Estrutura de navegação

### Agenda da conta

Compromissos sincronizados podem ser consultados e, quando o perfil possui escrita
na agenda da unidade, editados no portal. O formulário permite reagendar, trocar
responsável, ajustar duração e registrar confirmação, conclusão ou cancelamento.
O responsável é selecionado por identificador e filtrado pelo acesso à unidade.
A unidade permanece fixa na edição. Alterações usam a versão recebida no snapshot;
conflitos e validações aparecem dentro do formulário. A situação exibida vem do
registro, sem conclusão automática pela passagem do tempo.

A migração inclui validação de data, duração, tipo, situação e acesso do responsável.
Essas regras ainda precisam ser aplicadas e verificadas no Supabase configurado.

### Folha de produção

As fichas sincronizadas oferecem **Folha de produção**, com seleção do número de porções,
quantidades brutas proporcionais, rendimento, conservação, validade cadastrada, utensílios e
passos de preparo. Pontos críticos permanecem destacados. A impressão pelo navegador também
permite salvar PDF e inclui unidade, identificador e versão da ficha, horário de emissão e
campos para data da produção e responsável. Custos não aparecem nessa folha. O ajuste de
porções não altera a ficha nem recalcula tempo de preparo ou validade.

O código de impressão está implementado; paginação e impressão física ainda precisam de
verificação visual em navegador e impressora.

| Área | Tarefa principal | Vínculos necessários |
| --- | --- | --- |
| Visão geral | Ver prioridades do dia e situação por unidade | Unidade, agenda, rotina, NC |
| Rotinas e check-ins | Acompanhar execução e evidências | Unidade, modelo, responsável, visita |
| Não conformidades | Registrar, tratar e verificar eficácia | Resposta do checklist, evidência, ação |
| Plano de ação | Dar dono, prazo e desfecho a pendências | NC, unidade, responsável, verificação |
| Agenda | Planejar visitas e retornos | Unidade, responsável, rotina ou ação |
| Relatórios | Comparar execução e pendências | Unidade, período, checklist, seção |
| Unidades | Entrar no contexto da operação | Rotinas, NCs, agenda, etiquetas |
| Modelos e documentos | Manter checklists, POPs e referências | Versão, publicação, aplicação |
| Etiquetas | Conferir dados antes da impressão | Produto, lote, preparo, validade, unidade |

## Contrato de design

As três plataformas usam `design-system/tokens.json` como fonte da linguagem branca e azul. Verde fica reservado à marca e a estados positivos. Os dados de exemplo da demo precisam ser consistentes: Cozinha Central, Restaurante Sabor e Escola Primavera; ocorrência #042 de temperatura, #038 de identificação e #031 de higienização; etiqueta de Molho de tomate e lote `SF-0925-02` na prévia web. A landing page deve chamar explicitamente a demo de protótipo.

## Próximas fatias de produção

1. Provisionar Supabase e publicar `api.bopra.example` e `app.bopra.example` com TLS.
2. Aplicar a migração, provisionar a primeira organização e validar contas, RLS e recuperação de senha.
3. Completar sincronização do Android/iOS para modelos, documentos, anexos e agenda.
4. Aplicar e validar a migration em um projeto Supabase de staging, incluindo conflitos de versão, permissões e trilha.
5. Completar o checklist web com envio e consulta de anexos; validar o ciclo da visita e da ação corretiva com dados reais em staging.
6. Produzir dossiê oficial com autoria, filtros validados e evidências no servidor.
7. Homologar impressão térmica e validar os fluxos em operação real com usuários de cada perfil.

O objetivo é permitir que o mesmo registro seja encontrado a partir da unidade, da visita, do plano de ação e da etiqueta, sem duplicação de contexto.

### Cadastro de unidades

Responsáveis técnicas e nutricionistas podem criar e editar unidades da organização
conectada. O formulário inclui nome, segmento, CNPJ opcional, município, UF,
responsável local e fuso horário. CNPJ recebe validação de formato (14 dígitos),
sem consulta cadastral externa. A busca considera nome e município.

A RPC `save_portal_unit` deriva o autor de `auth.uid()` e exige vínculo técnico
ativo com a organização. A API fornece a organização da sessão autenticada.
A coluna `units.version` impede sobrescrita de alterações concorrentes. Um
identificador de operação e o hash do conteúdo permitem repetir a mesma
solicitação após falha de rede sem criar outra unidade ou evento. Unidade e
auditoria são salvas na mesma transação. Valores anteriores e novos ficam na
trilha append-only. Criação não concede acesso automaticamente à equipe da
cozinha; vínculos continuam dependendo da administração de acessos.

Aplicar `20260928010000_unit_administration.sql` antes de publicar a API atualizada.
A sintaxe JavaScript foi conferida; execução da RPC, RLS, concorrência, fluxo
visual e sincronização com Android ainda precisam de validação no ambiente
configurado. Unidades não são excluídas nem desativadas por este formulário.

### Contexto persistente de unidade

Contas reais possuem o seletor “Unidade em foco” em todas as áreas. “Abrir
unidade” seleciona seu identificador e abre as rotinas correspondentes. Visão
geral, listagens operacionais, busca, relatórios e exportações usam esse recorte.
A equipe é filtrada pelos identificadores de vínculo devolvidos pela API.
Roteiros comuns continuam disponíveis independentemente da seleção.

A preferência guarda somente o identificador no sessionStorage, por usuário e
organização, e é conferida contra as unidades autorizadas de cada snapshot. Se
o vínculo deixar de aparecer, a seleção volta para todas as unidades disponíveis.
O seletor não concede acesso: RLS e autorização do servidor continuam obrigatórios.
Nomes repetidos não são usados para filtrar os registros; formulários antigos
que identificam unidade pelo nome recusam ambiguidades e orientam selecionar
a unidade no contexto antes de cadastrar. Verificação visual e integração real
ainda pendentes; sintaxe JavaScript conferida.

### Equipamentos e faixas

Perfis técnicos podem cadastrar e editar equipamentos na área Temperaturas,
com unidade fixa após a criação, nome, mínimo, máximo, turnos obrigatórios e
situação ativa/inativa. O formulário exige faixa explícita, sem sugerir limites
operacionais. O servidor valida os campos e restringe o cadastro aos gestores
técnicos. Alterações usam a versão do snapshot e geram auditoria.

A medição feita no portal consulta a faixa vigente no servidor, recusa
equipamento inativo e calcula o resultado sem confiar no booleano enviado pelo
navegador. A sincronização móvel mantém a avaliação capturada durante trabalho
offline; mudar o cadastro não reavalia medições anteriores. Equipamentos entram
no snapshot já consumido pelo Android, com seus turnos obrigatórios.

Essas regras foram incorporadas à migration de fundação ainda não implantada.
A sintaxe JavaScript foi conferida. Execução SQL, fluxo visual e integração
com contas e aparelhos reais continuam pendentes.

O Android agora serializa a faixa histórica, o nome do equipamento e a autoria
da medição, campos antes presentes somente no registro local. A gravação local
passa a ser atômica com auditoria/outbox, confere equipamento ativo e unidade,
e recusa cadastro alterado desde a seleção. Toques simultâneos no mesmo
equipamento não iniciam gravações concorrentes; erros aparecem na tela.
Snapshots sem limites históricos são recusados para não substituir a medição
local por um registro incapaz de reconstruir sua avaliação. Filas antigas já
serializadas precisam de reconciliação; não se usa a faixa atual para inventar
a faixa de uma medição passada.

### Ações corretivas de temperatura

O portal permite registrar a ação adotada em uma medição fora da faixa, com
controle de versão e permissão de temperaturas na unidade. A leitura permanece
inalterada e a ação aparece com data e responsável. Registrar a ação não muda
a classificação da leitura nem comprova a temperatura posterior: é necessária
nova medição para esse acompanhamento. O servidor impede sobrescrever uma
ação já registrada e deriva seu autor da sessão autenticada.

No Android, a migração Room 9 separa a autoria da correção da autoria da leitura.
A gravação da ação, auditoria e outbox ocorre numa transação. O envio inclui
data e unidade; snapshots preservam os dados da correção. Registros legados
sem autor próprio informam essa ausência. Integração SQL e sincronização ainda
precisam de validação no ambiente configurado.

### Consulta e exportação das temperaturas

O histórico possui filtros por equipamento (identificador), datas inclusivas e
resultado: dentro/fora da faixa, sem avaliação, com ação ou sem ação registrada.
Indicadores, tabela e CSV usam a mesma função de recorte, respeitando a unidade
em foco. Intervalos invertidos mostram erro e bloqueiam exportação. Sem datas,
o recorte inclui todo o histórico carregado. Equipamentos ausentes do cadastro
atual continuam selecionáveis quando possuem medições históricas disponíveis.

O CSV informa identificador do registro, unidade, equipamento, data/hora,
leitura, limites históricos, avaliação, responsável pela medição e ação
corretiva com autor e horário. Datas de medição usam America/Sao_Paulo, conforme
a projeção atual da API; o instante da ação é exportado em UTC identificado.
A exportação usa o mecanismo existente de escape de CSV e neutralização de
fórmulas. Nomes históricos têm precedência sobre o cadastro atual.

A sintaxe JavaScript foi conferida. Filtros e exportação ainda precisam de
validação visual e de integração com um snapshot real.

### Integridade da importação no Android

A substituição do snapshot agora falha integralmente quando um registro de
tipo conhecido não pode ser importado. As remoções iniciais e gravações são
desfeitas pela transação Room; a cópia anterior e a fila offline permanecem.
O worker não marca a atualização como concluída e agenda nova tentativa.
Cancelamentos de coroutine são propagados. Tipos desconhecidos continuam
sendo ignorados e contabilizados para compatibilidade de versões.

Essa proteção evita atualização parcial, mas exige corrigir registros remotos
inválidos antes de receber a próxima carteira completa. Durante a falha, o
aparelho mantém a última cópia recebida, inclusive seu estado de acesso offline;
autorizações atuais continuam sendo cobradas pelo servidor em operações online.
O comportamento transacional foi compilado, mas ainda precisa de validação
com falhas de snapshot em aparelho e servidor configurados.

### Estado de sincronização na conta Android

Minha conta mostra falhas de envio, download e importação, mantendo a data da
última sincronização concluída. “Tentar sincronizar agora” solicita trabalho
único ao WorkManager, sujeito à conectividade; o aviso confirma a solicitação,
sem declarar sucesso antecipado. A mensagem de falha só é apagada após sucesso
completo ou encerramento/troca da sessão. Gravações desse estado conferem o
identificador da conta dentro da edição de preferências para evitar que um
worker antigo atualize a sessão de outro usuário.

A conclusão não é mais marcada quando ainda restam registros do usuário na
fila. O APK compilou; o ciclo offline/online e a troca de sessão durante envio
ainda precisam de validação em aparelho real.

### Acessos de membros existentes

Responsáveis técnicas e nutricionistas podem configurar os vínculos por unidade
de membros ativos com perfil Equipe da cozinha ou Cliente. O editor permite
escolher a unidade, ativar/desativar o vínculo e selecionar módulos. Perfis
técnicos mantêm seu acesso organizacional; o editor não altera o papel global
nem convida pessoas novas. Clientes continuam somente leitura nas regras do
servidor. Use o contexto “Todas as unidades” para encontrar membros ainda sem
vínculo com a unidade desejada.

A migration `20260928020000_unit_access.sql` adiciona versão aos vínculos e a RPC
`save_unit_access`, que verifica gestor, organização, membro ativo e unidade
ativa. A alteração e sua auditoria são atômicas, com valores anteriores/novos,
versão esperada e recibo idempotente. A API usa a organização autenticada e
proteção CSRF. Revogar acesso afeta as próximas consultas ao servidor; cópias
offline só são atualizadas na próxima sincronização bem-sucedida.

Aplicar a migration antes de atualizar a API. Sintaxe JavaScript conferida;
autorização SQL, concorrência, edição visual e propagação ao Android ainda
precisam ser validadas no ambiente configurado.

### Módulos por unidade no Android

O snapshot móvel passa a incluir `modulosPorUnidade` por profissional. A migração
Room 10 armazena esse mapa sem inferir vínculos a partir da união de módulos.
A checagem local de escrita em temperaturas (medições, ações e resfriamento) e
criação/baixa de lotes exige unidade atribuída e módulo correspondente. Perfis
técnicos mantêm o acesso de gestão às unidades recebidas; clientes permanecem
somente leitura. Contas antigas da cozinha precisam receber um snapshot com
vínculos explícitos antes dessas gravações.

A API continua sendo a autoridade de acesso. A aplicação dessa checagem a todos
os demais fluxos locais e o comportamento visual de cada tela ainda precisam
ser completados e validados; esta mudança não representa homologação integral
das permissões offline.

A checagem de módulos por unidade também está aplicada às gravações de visitas:
abertura, resposta, apontamento, atribuição/execução/verificação da ação e
encerramento. Respostas e apontamentos verificam se a visita pertence à unidade
e ainda está aberta. Atualizações da agenda exigem o módulo agenda da unidade
do compromisso, além de sua autoria e versão. As telas de abertura, resposta,
apontamento e encerramento tratam recusas com mensagem e não avançam após falha.
O início de resfriamento também passa a apresentar falhas de gravação. O APK
compilou; permanecem pendentes validações de runtime e a revisão dos outros
fluxos de acesso local.

### Consistência das visitas no Android

Abertura, resposta, apontamento e encerramento passam a executar suas gravações
e auditoria/outbox em transações Room. Quando uma não conformidade inclui foto
e item de roteiro, a resposta não conforme com os anexos é salva na mesma
transação pelo repositório, evitando que a tela conclua só metade da operação.
As telas bloqueiam chamadas concorrentes de abertura, salvamento e encerramento.
Arquivos de mídia e geração de PDF continuam fora da transação do banco. O APK
compilou; recuperação após falha de PDF e falhas de I/O ainda requerem validação
funcional no aparelho.

### Nova tentativa de PDF após encerramento

O modelo da tela mantém o relatório encerrado, incluindo o traçado da assinatura,
para repetir uma falha de geração de PDF sem chamar novamente o encerramento.
O botão informa a nova tentativa e os campos de assinatura deixam de ser editáveis
após o registro. O repositório rejeita reencerrar uma visita concluída.

Essa recuperação cobre a permanência do ViewModel (inclusive recomposições).
Persistir o relatório/traçado para recuperação após encerramento do processo
ainda está pendente. O APK compilou, sem validação de falha de arquivo em aparelho.
