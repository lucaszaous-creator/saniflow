# Membros, página inicial e interface Android — PR #7

Esta rodada implementa cadastro de pessoas com login próprio e redesenha a landing
e o Android conforme a escolha de interface clara, verde, cartões e navegação simples.
Os agentes dividiram backend/permissões, portal/landing e Android; a integração,
documentação e revisão ficaram com o agente principal.

## Fluxos entregues

No portal, **Equipe e membros → Cadastrar membro** permite informar nome, e-mail,
senha de teste, perfil, unidades e módulos. O administrador ocupa uma vaga ativa.
Contadores de membros/unidades, edição, desativação, reativação e proteção do último
gestor são conferidos no servidor. A mesma conta entra no portal e no app móvel.
Desativar revoga o acesso; as alterações preservam versão, idempotência e auditoria.
Cadastros concorrentes respeitam os limites de R$ 99/249/599 e 1/3, 5/15, 20/50.

O backend Supabase inclui migration e provisionamento Auth em duas etapas, com UUID,
nonce e capacidade reservados, sem apagar contas durante recuperação de falhas.
A chave administrativa é isolada no endpoint Auth; o cliente de dados continua
usando a chave pública e a sessão do usuário. A ativação exige configuração do
operador e catálogo de preços confirmado, conforme `api/README.md` e
`infra/supabase/README.md`. Não foram criadas contas em serviços externos.

A landing apresenta uma amostra fictícia interativa, módulos, planos, condições
da avaliação e FAQ. As telas do Android usam cartões, tipografia legível e ações
maiores, conservando os registros e callbacks operacionais. Impressão continua
fora do fluxo ativo. As capturas de landing/equipe neste diretório são do navegador
local; imagens Android são capturas nativas, sem montagem.

## Evidência local

| Verificação | Resultado | Escopo |
| --- | --- | --- |
| API `npm run check` | Aprovado | Sintaxe, inclusive novos módulos/scripts |
| API `npm test` | 124/124, zero falhas/exclusões | Contratos, autenticação, membros, permissões, planos e reentregas; saída no console |
| PostgreSQL 18.4 Windows | 253/253 checks SQL | Cluster descartável, Auth/Storage SQL mínimos, sem carga |
| Membros/RPC em PostgreSQL | 20/20 | Concorrência, capacidade, nonce, replay, revogação e isolamento entre organizações |
| Portal no Edge headless | 13 cenários de membros + 10 de assinatura | Login individual, permissões, revogação, planos e layout móvel de 390 px |
| Android API 36 | 16/16 instrumentados, zero falhas/exclusões | Interface nativa, produção/sync/snapshot HTTP, login pelos campos reais e recuperação 503 |
| Android debug/release | Build aprovado; release sem assinatura | Mesma fonte da suíte final |
| Android unitários/lint | 44 aprovados; um opt-in Supabase ignorado; lint zero erros/47 avisos | O teste opt-in depende do ambiente Supabase completo |
| Conferências Python | Oito scripts aprovados | Tokens, textos, Kotlin, Swift, layout, promessas, prévias e ausência de impressão |

[`postgres-membros.json`](postgres-membros.json) preserva os resultados individuais
sem copiar credenciais, corpos de contas ou o banco persistente.
O SDK Auth administrativo tem testes HTTP separados; esses checks SQL não equivalem
à homologação completa do GoTrue, PostgREST, SMTP ou Stripe.

[`android-api36-final.xml`](android-api36-final.xml) contém os 16 testes nativos.
Uma rodada intermediária de 15 passou antes de descobrirmos no login manual que
a troca de tela cancelava o escopo que importava a carteira. A correção mantém
o escopo no portão de acesso, sem tornar as requisições não canceláveis. A nova
regressão percorre campos/botão reais, exige snapshot concluído e unidade sem retry.
O teste de recuperação simula primeiro snapshot 503, permite repetir sem outro
login e confirma que uma falha posterior preserva a unidade offline.

Uma primeira tentativa de executar a suíte de 16 teve 15 aprovações e uma recusa
de login após alcançar cinco entradas em 15 minutos nas execuções/manobras anteriores.
O relatório foi preservado em `tmp/localhost/android-redesign/suite-16-rate-limited`.
Reiniciamos o servidor mantendo a mesma base persistida e os limites de autenticação
e códigos. A reexecução final aprovou 16/16; não houve mudança de fonte entre ambas.

| Artefato final | SHA-256 |
| --- | --- |
| `android/app/build/outputs/apk/debug/app-debug.apk` | `40B3D3C2DFE6483D2EE0AC7BC7BB37CCA247FA9178DC2BD0B60BFBFE41EE9769` |
| `android/app/build/outputs/apk/release/app-release-unsigned.apk` | `B23E416B5462C471ED9AA0458398236B447BC2B75330F5F1F5A3142FD3C599E3` |

O APK debug é o instalado no emulador. Release precisa de configuração HTTPS e
assinatura para distribuição. Não houve instalação em aparelho físico.

## Revisão ao vivo

Site: <http://localhost:4173/>. Portal: <http://localhost:4173/portal/>.
O emulador API 36 usa o mesmo servidor por `http://10.0.2.2:8080`.
Login fictício: `teste@example.invalid` / `LocalTeste123!`.
O roteiro de inicialização está em [`../testes-funcionais-local.md`](../testes-funcionais-local.md).

Os dados da revisão usam `tmp/localhost/redesign-state.json`. A base anterior
`state.json` foi preservada: repetidas instalações/identidades de testes haviam
consumido suas reservas de códigos. O limite real de 999 códigos por unidade/dia
foi mantido. Servidores permanecem restritos ao loopback.

O Mobile App Builder contribuiu com os guias de telas e autenticação. O plugin
instalado não oferece editor visual nem simulador próprio; a revisão usa o emulador
Android real e o código Compose. Não houve contratação de VPS, domínio, publicação
nas lojas nem cobrança. A PR permanece em rascunho.

Os builds iOS anteriores foram comprovados em runner macOS; esta rodada altera
somente seus tokens de cores/raios compartilhados. Os resultados históricos e os
gates de desempenho que variaram entre rodadas permanecem em
[`../validacao-funcional-2026-10-03/builds-e-testes-finais.md`](../validacao-funcional-2026-10-03/builds-e-testes-finais.md).
Não se atribui novo resultado do Jev nem capacidade de VPS a estas mudanças.
