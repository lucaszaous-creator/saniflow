# App Android: relatório de outubro e alinhamento (03/11/2026)

O relatório de 20 a 25/10, consolidado em `docs/plano-de-confianca.md`, juntou cinco
revisões: pendências de produção, front-end, infra e DX, experiência do cliente e
SEO/AEO/GEO. Ele foi aplicado no site e no portal (PR #12). Esta rodada leva ao app
Android o que vale para ele e corrige o desalinhamento visto no emulador `Bopra_Pixel`,
tela por tela.

## Itens do relatório levados ao app

| Item do relatório (portal) | No app |
| --- | --- |
| A recusa por assinatura vencida explica o que fazer, em vez de "o servidor recusou" | A fila de sincronização mostrava o código cru (`ASSINATURA_NECESSARIA`, `VERSAO_CONFLITANTE`...). Agora mostra o texto do portal (`core/.../sync/MotivoDeRecusa.kt`). Uma recusa por assinatura avisa que nada se perdeu e não oferece "Arquivar e usar versão do servidor", que descartaria o registro. |
| Rodapé com Guias e Suporte | A tela Mais ganhou o grupo **Ajuda**: Guias de boas práticas, Falar com o suporte (`contato@<domínio>`) e Privacidade e termos. Os endereços saem de `PORTAL_BASE` (`dados/EnderecosDoSite.kt`). Em endereço local ou provisório o suporte não aparece. |
| Saudação conforme o horário | Já existia (`saudacao()` no Início). |
| Textos de produção, sem "localhost" nem "em desenvolvimento" | Nenhum texto assim no app. "Demonstração" aparece só no modo de demonstração. |
| Regra de senha | A entrada aceita 8 caracteres porque há contas antigas; a nova senha exige 12, como no portal. Sem mudança. |
| Faixa com os dias restantes da avaliação | **Não feita.** O app não tem como ler a assinatura: `/v1/portal/assinatura` só aceita a sessão web de quem gerencia. Precisa de uma rota de leitura com o token do app, numa mudança da API. |

## Alinhamento e acabamento

- **Cabeçalho das telas** (`CabecalhoDeTela`, 46 telas): o selo de estado ("Pendente de
  validação", "0,0%", "2 críticos") saiu do lado do título e foi para baixo do subtítulo.
  Antes ele quebrava "Plano APPCC" e "Manual e POPs" em duas linhas. O botão de voltar e
  a marca seguem a primeira linha do título e não descem quando o subtítulo tem duas linhas.
- **Indicadores** (`IndicadoresDaArea`): os cartões lado a lado têm a mesma altura e o
  número na mesma linha, mesmo quando um rótulo quebra ("Lotes baixados").
- **Mais**: os grupos usam a margem de 20 dp da página (estavam em 16 dp, fora da linha do
  título e da busca).
- **Agenda**: o título "04/11 · 0 compromissos" estava com a margem dobrada.
- **Ocorrências**: o estado vazio estava mais estreito que o botão acima (margem dobrada).
  `EstadoVazio` ganhou `comMargem = false` para listas que já têm margem.
- **Minha conta**: os divisores iam de ponta a ponta; agora acompanham a margem dos cartões.
- **Equipe**: o selo do perfil foi para baixo do nome, que antes quebrava em duas linhas
  cortadas. Pessoa sem módulo liberado mostra "Nenhum módulo liberado" em vez de um título vazio.
- **Equipamentos**: a faixa aparecia como "0.0 a 4.0 °C"; agora é "0 a 4°C", como em Temperaturas.
- **Plurais**: "1 produtos", "1 regras", "compromisso(s)", "1 desvio", "1 críticos",
  "registrada(s)" e "não gravado(s)" agora concordam com o número.
- **Treinamentos**: "nota mínima 80%" quebrava e deixava o "80%" sozinho na linha; agora é "mínimo 80%".
- **Rota desconhecida**: um pedido de abertura com rota que o app não conhece
  (`br.com.bopra.ROTA`, que qualquer app pode enviar) fechava o aplicativo. Agora abre o Início.

## Segunda leva: componentes compartilhados

- **Cartão de registro** (`CartaoDeRegistro`): o selo divide a linha só com o título. O
  detalhe e o rodapé usam a largura toda; antes, "Sem leitura" quebrava por causa do selo.
- **Seções** (`SecaoDaArea`): 20 dp antes e 8 dp depois em todas as áreas, para que um grupo
  novo se separe do anterior e fique junto do que apresenta. A ação secundária da seção
  vira link na linha do título (`acao = "Gerenciar" to ...`), com alvo de 48 dp.
- **Marca do cabeçalho**: `bopra_mark.png` tem 174 de 512 px transparentes à direita, e
  o "b" terminava 8 dp antes da borda dos cartões. Agora a marca está compensada e alinhada.
- **Temperaturas**: o botão "Equipamentos", que repetia o título da seção, virou o link
  "Gerenciar". O resfriamento ganhou seção própria, com a explicação do cronômetro junto
  do botão. O detalhe do cartão ficou "Faixa 0 a 4°C · sem leitura no turno", e a barra
  tracejada sai quando ainda não há leitura.
- **Documentos**: o cartão do dossiê somava espaçadores ao espaçamento do bloco e abria um vão.

- **Visitas**: "Iniciar visita técnica" é a única ação grande; "Gerenciar modelos de visita"
  virou link logo abaixo dela.
- **Documentos**: o botão "Cadastrar documento" acima dos filtros virou o link "Cadastrar" no
  título da lista ("Documentos da unidade").
- O link é o componente `LinkDaArea`, o mesmo usado na ação das seções.

## Conferência

- As telas foram capturadas antes e depois no emulador `Bopra_Pixel` (1080×2400, 420 dpi).
- Testes novos: `core/src/test/.../MotivoDeRecusaTest.kt` e `android/app/src/test/.../EnderecosDoSiteTest.kt`.
