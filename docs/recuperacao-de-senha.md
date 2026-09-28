# Recuperação de senha

O portal oferece “Esqueci minha senha” e o Android abre esse fluxo no navegador.
O usuário informa o e-mail; a API usa Supabase Auth para enviar o link. A resposta
não confirma se o endereço possui uma conta. Há limite de tentativas por IP e
verificação da origem do portal em ambos os endpoints.

## Configuração necessária

1. Configure SMTP no projeto Supabase.
2. Defina `PASSWORD_RECOVERY_URL=https://app.saniflow.com.br/` na API e inclua essa
   URL entre os redirecionamentos permitidos do Supabase Auth.
3. Substitua o template **Reset Password** pelo conteúdo de
   `infra/supabase/templates/recovery.html`. O template padrão não atende a este fluxo.
4. Implante a API e os arquivos atualizados do portal juntos.

O link carrega apenas o hash de recuperação no fragmento. O portal remove o
fragmento do histórico e mantém o valor apenas em memória. O hash só é consumido
quando a pessoa envia a nova senha e sua confirmação. A API verifica o OTP de tipo
`recovery`, atualiza a senha e encerra a sessão de recuperação. Nenhum JWT é enviado
ao JavaScript do portal. O usuário entra novamente após a conclusão.

Links inválidos, expirados ou usados exibem uma mensagem para solicitar outro.
Se o Auth rejeitar a senha após consumir o link, também será necessário outro link.
As regras de complexidade adicionais seguem a configuração de senha do Supabase.

## Estado da entrega

Fluxo implementado no código; envio de e-mail, expiração e redefinição real ainda
dependem de configuração e verificação no projeto Supabase. Não foram enviados
e-mails durante a implementação.

Referências: [recuperação de senha](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail),
[verificação de OTP](https://supabase.com/docs/reference/javascript/auth-verifyotp) e
[templates](https://supabase.com/docs/guides/auth/auth-email-templates).
