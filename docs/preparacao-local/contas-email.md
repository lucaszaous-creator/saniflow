# Contas e recuperação de acesso em localhost

O ambiente local possui contas individuais, permissões por organização/unidade/módulo e recuperação de senha funcional. Os e-mails são capturados em uma caixa local, em memória. Não há SMTP, convite automático, envio externo nem validação de entregabilidade.

## Caixa de mensagens

A caixa fica em `http://localhost:8291/`. Seu acesso utiliza uma chave própria da instalação local, diferente de senha de usuário, token de sessão e chave de métricas. A chave é informada somente no formulário de acesso; não entra em URLs. A sessão da caixa usa cookie HttpOnly com SameSite Strict e duração de uma hora. Host, origem e endereço remoto são verificados para restringir o serviço a loopback.

O servidor local deve iniciar a caixa com `createLocalMailWeb({ recovery: app.localMailRecovery, adminKey })`, escutando em `127.0.0.1:8291`. A API opcional de operador `/v1/local/emails` exige a mesma chave privada no cabeçalho Authorization, além de loopback. As listagens exibem destinatário, assunto e datas; links de recuperação aparecem apenas no detalhe autenticado. Nunca publique a chave nem a caixa local na internet.

## Jornada de recuperação

1. No portal `http://localhost:4173/portal/`, selecione **Esqueci minha senha** e informe o e-mail fictício de uma conta ativa.
2. A resposta pública é a mesma para conta ativa, conta suspensa e e-mail inexistente. Suspensão não pode ser desfeita por recuperação.
3. Entre na caixa local, atualize as mensagens e abra o detalhe do destinatário.
4. Selecione **Abrir recuperação no portal**. O link abre a tela normal de redefinição do portal. O fragmento de recuperação é removido do endereço pelo portal antes de outras ações.
5. Defina e confirme uma senha de 12 a 128 caracteres, contendo maiúscula, minúscula, número e símbolo.
6. Entre novamente com a nova senha. Sessões web, bearer e refresh anteriores desse usuário devem ser recusadas; outras organizações e o histórico operacional devem permanecer intactos.

Cada link dura 30 minutos e aceita uma única verificação. Solicitar outro link invalida o anterior. Verificações simultâneas não podem resgatar o mesmo link duas vezes. A sessão interna de redefinição dura até cinco minutos e não é apresentada ao navegador. Depois da redefinição, o usuário precisa autenticar normalmente.

Tokens de recuperação não são gravados no JSON operacional nem em logs. A caixa conserva até 100 mensagens por processo; reiniciar a API apaga as mensagens e invalida todos os links pendentes. Isso é uma característica intencional da captura local, não uma política de armazenamento de e-mails em produção.

## Persistência e isolamento

A alteração de senha é realizada por um callback de commit atômico. O contrato exige que falhas de persistência preservem a senha anterior e suas sessões; a invalidação dos mapas de tokens só ocorre após a gravação bem-sucedida. O link já resgatado não pode ser reaproveitado após falha: solicite uma nova recuperação.

Os testes usam fixtures isoladas, e-mails `example.invalid` e arquivos temporários. Não alteram as contas nem o histórico do servidor aberto para o usuário.

## Evidência automatizada

Execute no diretório `api`:

```powershell
node --test --test-concurrency=1 test/local-members.test.js test/local-mail.test.js test/local-recovery-integration.test.js
```

Esta rodada passou em **19 de 19 testes**, cobrindo oito testes de contas, oito testes do adaptador/caixa e três testes integrados dos endpoints públicos de recuperação. A cobertura inclui cadastro individual, autoria, módulos, limites, concorrência, versões, CSRF, separação entre duas organizações, último administrador, revogação, hashes/reinício, token de uso único/expirado/substituído, falha de commit e restrições da caixa.

Os três testes integrados passam pelas rotas reais `/v1/web/acesso/recuperar` e `/v1/web/acesso/redefinir`, usando o SDK Auth com transporte simulado: comprovam resposta sem enumeração, senha forte, origem, expiração/substituição/replay, suspensão, isolamento de empresas e a recusa das antigas sessões web/bearer/refresh. Uma fixture persistente é reiniciada para confirmar a nova senha e a conservação dos dados, sem persistir tokens nem senha em texto. O teste de falha de commit está no contrato do adaptador; não injeta falha de disco no servidor aberto. Isso não equivale a executar GoTrue/Supabase Auth real ou SMTP real.

## O que continua externo

Configuração de SMTP e DNS de envio, autenticação real Supabase/GoTrue, entregabilidade, reputação do remetente e domínios públicos ainda requerem homologação no ambiente definitivo. A caixa local e seus endpoints de operador não devem ser implantados em produção.
