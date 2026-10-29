# Recuperação de senha

O portal e o Android oferecem “Esqueci minha senha”. O usuário informa o e-mail; a
API usa Supabase Auth para enviar o link. A resposta não confirma se o endereço
possui uma conta. Há limite de tentativas por IP.

| Origem do pedido | Rotas | Link do e-mail |
|---|---|---|
| Portal | `/v1/web/acesso/recuperar` e `/redefinir`, com verificação da origem | `PASSWORD_RECOVERY_URL#recovery_token=…` |
| Android | `/v1/acesso/recuperar` e `/redefinir`, sem cookies, como `/v1/acesso/entrar` | `https://<portal>/redefinir-senha/#recovery_token=…` |

No celular com o app, o link `/redefinir-senha/` é um App Link e abre a tela de nova
senha. Sem o app (computador, outro celular), a página `site/redefinir-senha/`
repassa o fragmento ao portal, que mostra “Definir nova senha”. O iOS ainda abre o
portal no navegador.

## Configuração necessária

1. Configure SMTP no projeto Supabase.
2. Defina `PASSWORD_RECOVERY_URL=https://app.bopra.example/` na API e inclua essa
   URL entre os redirecionamentos permitidos do Supabase Auth. Inclua também
   `https://<portal>/redefinir-senha/`, usada pelos pedidos do app.
3. Substitua o template **Reset Password** pelo conteúdo de
   `infra/supabase/templates/recovery.html`. O template padrão não atende a este fluxo.
4. Publique `/.well-known/assetlinks.json` no domínio do portal com a impressão
   SHA-256 do certificado de assinatura do app. Sem ele, o Android 12+ abre o link
   no navegador e a recuperação continua pelo portal.
5. Implante a API e os arquivos atualizados do portal juntos.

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
