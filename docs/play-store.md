# Bopra na Play Store

O Bopra sai no Play como **atualização do app Royal Manutenção**
(`com.royalhoteis.manutencao`, repositório `lucaszaous-creator/royal-manutencao-mobile`).
Esse cadastro já passou pelos 14 dias de teste fechado e está em produção, então
o Bopra não repete o teste. Para o Play aceitar, o AAB precisa ter o mesmo pacote,
estar assinado com a mesma chave de upload e ter `versionCode` maior que o último
enviado. O último do Royal Manutenção foi o 11 (tag `android-1.0.8-11`).

## Antes de enviar: o que muda para quem já usa o app

- **Quem tem o Royal Manutenção instalado recebe o Bopra como atualização.** O
  app de manutenção some do aparelho dessas pessoas. Combine antes com a equipe
  que usa o app hoje (ou mova a manutenção para outro canal).
- **O pacote fica para sempre `com.royalhoteis.manutencao`.** O nome do pacote
  quase não aparece (só no link da loja), mas não dá para trocar depois.
- **Avaliações, notas e downloads do Royal Manutenção passam para o Bopra.**
- **O nome do desenvolvedor na loja é o da conta do Play.** Se a conta estiver no
  nome da Royal Hotéis, é esse nome que aparece embaixo do Bopra.

## 1. Segredos no GitHub (uma vez)

Os segredos do repositório `royal-manutencao-mobile` não podem ser lidos nem
copiados: o GitHub só guarda. É preciso o **arquivo da chave de upload original**
(`.jks` ou `.keystore`) e as senhas dela.

Em `saniflow`, **Settings > Secrets and variables > Actions**, crie:

| Segredo | Valor |
| --- | --- |
| `BOPRA_PLAY_KEYSTORE_BASE64` | o arquivo da chave em base64 (`base64 -w0 arquivo.keystore` no Linux; `[Convert]::ToBase64String([IO.File]::ReadAllBytes("arquivo.keystore"))` no PowerShell) |
| `BOPRA_PLAY_KEYSTORE_PASSWORD` | a senha do keystore |
| `BOPRA_PLAY_KEY_ALIAS` | o alias da chave |
| `BOPRA_PLAY_KEY_PASSWORD` | a senha da chave |

**Sem o arquivo da chave:** se o app usa a Assinatura de apps do Google Play (o
padrão), dá para pedir a troca da chave de upload no Play Console (Configuração >
Integridade do app > Assinatura de apps > Solicitar redefinição da chave de
upload). O Google leva alguns dias para aprovar.

## 2. Gerar o AAB

Em **Actions > Android para a Play Store > Run workflow**:

- `version_code`: maior que o último enviado (12 na primeira vez; depois, sempre
  +1);
- `version_name`: o número que aparece na loja (ex.: `2.0.0`);
- `dominio`: `bopra.com.br`.

O workflow monta o AAB com o pacote do Play, confere pacote, versão e assinatura
(`ferramentas/android-release-inspecionar.py`) e guarda o arquivo como artefato
por 3 dias. Baixe-o na página da execução.

## 3. Atualizar a página da loja (Play Console)

Antes de enviar a versão, troque o conteúdo do cadastro, senão a revisão recusa
ou a loja mostra um app que não é o Bopra:

- **Página principal da loja:** nome (Bopra), descrição curta e completa, ícone,
  gráfico de recursos e capturas de tela do Bopra.
- **Categoria:** Produtividade (ou Negócios).
- **Classificação de conteúdo:** responder o questionário de novo.
- **Segurança dos dados:** declarar o que o Bopra coleta:
  - nome, e-mail e login da conta;
  - localização aproximada e precisa, só na abertura e no encerramento da visita;
  - fotos tiradas pelo usuário (evidências da visita e documentos);
  - registros de trabalho (temperaturas, lotes, visitas);
  - tudo com criptografia em trânsito (HTTPS);
  - como a pessoa pede a exclusão da conta e dos dados: o Play exige um link ou
    caminho para isso. Confirme com a política de privacidade antes de declarar.
- **Permissões que pedem declaração:** `FOREGROUND_SERVICE_SPECIAL_USE` exige a
  justificativa de uso especial no formulário de serviços em primeiro plano.
- **Público-alvo:** adultos (uso profissional).
- **Política de privacidade:** `https://bopra.com.br/privacidade.html`.

## 4. Enviar

1. **Testes > Teste interno > Criar versão** e envie o AAB. Instale pelo link do
   teste interno e confira login, sincronização, câmera e localização.
2. Com tudo certo, **Produção > Criar versão** com o mesmo AAB.
3. Use o **lançamento gradual** (por exemplo, 20%) nos primeiros dias.

## Conferências antes de cada envio

- O `versionCode` é maior que o último aceito pelo Play.
- O pacote no AAB é `com.royalhoteis.manutencao` (o workflow confere).
- O servidor de `bopra.com.br` está no ar e a conta de teste entra pelo app.
