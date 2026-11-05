# Contas de revisão das lojas

Desde 05/11/2026 os apps da loja **não têm demonstração** (decisão do dono: uma
demonstração pública deixa a concorrência percorrer o produto e parece amadora
para quem compra). A entrada de demonstração existe só nas compilações de
desenvolvimento e teste: o `debug` do Android (`BuildConfig.DEMONSTRACAO`) e a
configuração Debug do iOS (`#if DEBUG`), que rodam os testes e as capturas.
Detalhes em `android/app/src/main/kotlin/br/com/saniflow/dados/EntradaDeDemonstracao.kt`
e `ios/Saniflow/Dados/EntradaDeDemonstracao.swift`.

Na versão da loja, a tela de entrada mostra "Ainda não tem conta?" e leva ao
formulário do site (`https://bopra.com.br/#contato`), onde a empresa pede a
avaliação de 14 dias ou uma conversa.

Sem demonstração, a Apple e o Google precisam de **uma conta que funcione no
servidor de produção**. Sem ela, a revisão recusa o envio (App Store, diretriz
2.1; Google Play, "Acesso ao app").

> **Nunca ponha e-mail com senha de revisão no repositório**, nem neste arquivo,
> nem em issue, PR ou log. A senha fica no gerenciador de senhas da operação e
> só é colada nos campos das lojas.

## 1. Criar a organização de revisão na produção

Uma organização só para a revisão, criada pelo mesmo fluxo de qualquer cliente
(convite da primeira responsável técnica). Na VPS
([`../lancamento-na-vps.md`](../lancamento-na-vps.md), seção 8):

```bash
sudo infra/deploy/instalar.sh --dominio bopra.com.br --email-operacao EMAIL-DA-OPERACAO \
  --criar-conta revisao-apple@bopra.com.br "Revisão Apple" "Cozinha Revisão Bopra"
```

1. Use endereços do domínio que a operação lê (apelidos da caixa de contato):
   o convite e a recuperação de senha chegam neles.
2. Abra o link do convite que o instalador mostra e defina uma senha forte,
   gerada pelo gerenciador de senhas. Guarde-a lá, com o nome da loja.
3. No portal (`https://app.bopra.com.br`), em "Equipe e membros", convide mais duas pessoas
   na mesma organização:
   - `revisao-google@bopra.com.br`, responsável técnica, para o Google Play.
     Cada loja com o seu acesso: dá para trocar uma senha sem derrubar a outra
     revisão.
   - `revisao-cozinha@bopra.com.br`, equipe da cozinha: mostra a visão da
     cozinha (Início, Produção, Validades, Temperaturas), que antes o revisor
     via pela troca de pessoa da demonstração.

## 2. Dados de exemplo

O revisor precisa encontrar uma cozinha em uso, e não telas vazias. Entre uma
vez no portal com a conta de revisão e cadastre, sem nenhum dado pessoal real:

- uma unidade (por exemplo, "Cozinha Central", em São Paulo);
- dois equipamentos com faixa de temperatura (câmara fria de 0 a 4 °C e
  geladeira de 2 a 6 °C);
- três produtos com validade (por exemplo, arroz cozido, molho de tomate e
  frango desfiado);
- uma visita agendada para a semana do envio, com o roteiro da RDC 216.

Depois, entre no app (iPhone ou Android) com a conta da cozinha e registre uma
leitura de temperatura e uma etiqueta de lote, para o Início e as Validades não
abrirem vazios. Repita antes de cada envio se os lotes já tiverem vencido.

## 3. Manter a conta válida

A organização nasce com a avaliação de 14 dias, sem cartão. Uma revisão que
demora ou volta depois disso encontraria a conta sem poder gravar. Antes de cada
envio, confira na área de assinatura do portal que a organização de revisão ainda grava;
se a avaliação terminou, a operação prorroga a avaliação ou marca a organização
como assinante. Hoje não há comando no repositório para isso: é uma alteração
feita pela operação no banco.

Não use essa organização para outra coisa, e não a conte nas métricas de
clientes.

## 4. Onde colar as credenciais

### App Store Connect

App > a versão a enviar > **Informações para a revisão do app** (App Review
Information):

1. Marque **Login necessário** (Sign-in required).
2. **Nome de usuário:** `revisao-apple@bopra.com.br`. **Senha:** a do
   gerenciador de senhas.
3. **Notas:** o texto em inglês de [app-store.md](app-store.md), seção 6, que
   explica as duas visões (responsável técnica e cozinha). Troque
   `KITCHEN-USERNAME` e `KITCHEN-PASSWORD` pela conta `revisao-cozinha@` só no
   campo do App Store Connect; o campo de notas é visto apenas pela revisão.

### Google Play Console

App > Política e programas > **Conteúdo do app** > **Acesso ao app**:

1. Escolha **"Todas ou algumas funcionalidades estão restritas"**.
2. Adicione uma instrução (texto em [google-play.md](google-play.md), seção 3)
   com nome `Conta de revisão`, usuário `revisao-google@bopra.com.br` e a senha
   do gerenciador de senhas.
3. Apague a instrução antiga "Demonstração" se ela ainda estiver lá: a versão
   nova não tem esse caminho, e a revisão recusa instrução que não funciona.

## 5. Depois da revisão

Mantenha as contas ativas enquanto o app estiver nas lojas: a Apple e o Google
voltam a entrar a cada atualização. Troque a senha se ela vazar e atualize os
dois consoles no mesmo dia.
