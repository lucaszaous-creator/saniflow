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

## 1. Onde o AAB é gerado

A chave de upload do Royal Manutenção só existe nos segredos do repositório
`royal-manutencao-mobile` (o GitHub não deixa ler nem copiar segredo). Por isso o
AAB do Bopra é montado **lá**, pelo workflow **Bopra para o Play**
(`royal-manutencao-mobile/.github/workflows/bopra-play.yml`): ele baixa o código
deste repositório, monta o Android com o pacote `com.royalhoteis.manutencao`
(`-Psaniflow.applicationId`), assina com a chave que já está lá, confere pacote,
versão e assinatura (`ferramentas/android-release-inspecionar.py`) e publica o
AAB como release daquele repositório.

Uma vez, no repositório `royal-manutencao-mobile`, crie o segredo
**`SANIFLOW_TOKEN`**: um token de acesso fino (GitHub > Settings > Developer
settings > Fine-grained tokens) só com **Contents: Read-only** no repositório
`saniflow`, que é privado. Os segredos de assinatura (`ANDROID_KEYSTORE_*`,
`ANDROID_KEY_*`) já estão lá.

## 2. Gerar o AAB

Em `royal-manutencao-mobile`, **Actions > Bopra para o Play > Run workflow**:

- `version_code`: maior que o último enviado (12 na primeira vez; depois, sempre
  +1);
- `version_name`: o número que aparece na loja (ex.: `2.0.0`);
- `dominio`: `bopra.com.br`;
- `ref`: `main`.

O AAB fica na página de **Releases** daquele repositório, com a tag
`bopra-<versão>-<código>`.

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
