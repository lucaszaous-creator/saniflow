# Roteiro de teste da nutricionista (conta real)

Para a primeira cliente testar o Bopra sozinha, no tempo dela, com dados que ela
mesma cria. A conta é criada pelo instalador (`--criar-conta`) e já começa com
**14 dias de avaliação**, sem cartão. O espaço demonstrativo continua no mesmo
endereço, no botão "Explorar espaço demonstrativo" da tela de entrada.

Os nomes dos botões vêm dos testes que rodam na conta real
(`tests/portal-areas.e2e.ts`). A ordem segue os "Primeiros passos" que o próprio
portal mostra na Visão geral.

## Mensagem para mandar (WhatsApp ou e-mail)

> Oi! O Bopra está no ar para você testar com os seus dados.
>
> **Endereço:** https://app.SEUDOMINIO.com.br/portal/
> **E-mail:** (o seu)
> **Senha provisória:** (a que o instalador mostrou)
>
> No primeiro acesso, clique em "Esqueci minha senha" e crie a sua. Você tem 14
> dias de avaliação, sem cartão. Se quiser só olhar com dados de exemplo, use o
> botão "Explorar espaço demonstrativo".
>
> Sugestão do que testar, uns 20 minutos no total (pode ser em dias diferentes):
>
> 1. **Unidades → Nova unidade:** cadastre uma cozinha que você atende.
> 2. **Temperaturas → Cadastrar equipamento:** a câmara fria, com faixa de 0 a 5 °C.
>    Depois **Nova medição** com **9 °C**. Veja o que acontece na Visão geral.
> 3. **Validades e lotes → Novo lote:** um preparo de hoje, com validade.
> 4. **Rotinas e check-ins → Novo check-in:** abra uma visita e responda alguns
>    itens do roteiro da RDC 216.
> 5. **Não conformidades:** registre um achado e defina a ação corretiva.
> 6. **Equipe e membros → Convidar pessoa:** convide alguém da cozinha. A pessoa
>    recebe o convite por e-mail e escolhe a própria senha.
> 7. **Agenda → Novo compromisso:** marque a próxima visita.
> 8. **Relatórios:** exporte o resumo.
>
> Depois me conta: o que foi fácil, onde travou e o que faltou para você usar no
> dia a dia.

## O que ela deve ver em cada passo

| Passo | Resultado esperado |
|---|---|
| 1. Nova unidade | A unidade aparece na lista e passa a valer nos outros formulários. |
| 2. Medição de 9 °C | A leitura fica marcada fora da faixa e vira **pendência** na Visão geral até ter ação corretiva. O alerta por e-mail sai em até 1 minuto para a RT. |
| 3. Novo lote | O lote entra em Validades com o semáforo do prazo; perto do vencimento, aparece nas pendências. |
| 4. Novo check-in | A visita abre com o roteiro de 48 itens em 12 blocos; o que ela responder fica salvo. |
| 5. Não conformidade | A NC fica aberta até a ação corretiva ser executada e a eficácia verificada. |
| 6. Convidar pessoa | O convite aparece em **Convites pendentes**; a pessoa recebe o e-mail "… convidou você para … no Bopra", cria a senha no link e entra só nas unidades e módulos liberados. |
| 7. Novo compromisso | O compromisso aparece na Agenda. |
| 8. Exportar resumo | Baixa um CSV com o que ela registrou. |

## Para quem acompanha

- Tudo o que ela gravar fica no servidor: dá para acompanhar entrando com a
  conta dela ou pelo backup diário.
- O app Android apontando para o servidor sai pelo workflow manual **APK para a
  cliente** (Actions → APK para a cliente → Run workflow, com o domínio).
- Os 14 dias contam a partir da criação da conta. Crie a conta perto do dia em
  que ela for testar.
