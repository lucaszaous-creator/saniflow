# Colocar o Bopra no ar

Roteiro para quem vai comprar o domínio, a VPS e ligar os pagamentos. Tudo o
que roda na VPS já foi instalado e testado em Docker, do mesmo jeito, pelo CI
(jobs "Instalação na VPS" do workflow "Verificação"): HTTPS, login, e-mails,
pagamentos de teste, backup e restauração.

Tempo estimado: 1 hora, fora a espera do DNS e da ativação da conta Stripe.

## 1. Domínio

Compre o domínio (por exemplo, no Registro.br para `.com.br`). O Bopra usa três
endereços nele:

| Endereço | Para quê |
| --- | --- |
| `seudominio.com.br` | site (landing, guias) |
| `app.seudominio.com.br` | portal do cliente |
| `api.seudominio.com.br` | API dos aplicativos e webhook da Stripe |

## 2. VPS

- **Sistema:** Ubuntu 24.04 LTS.
- **Tamanho para começar:** 2 vCPU, 4 GB de RAM e 40 GB de disco. O banco, a API
  e o proxy cabem com folga até as primeiras dezenas de clientes.
- **Portas abertas no firewall do provedor:** 22 (SSH), 80 e 443.

Anote o **IP** da VPS.

## 3. DNS

No painel do domínio, crie três registros do tipo **A** apontando para o IP da
VPS: `@` (o domínio puro), `app` e `api`. Espere propagar (de minutos a
algumas horas). Para conferir, rode `ping app.seudominio.com.br`: o IP precisa
ser o da VPS.

## 4. E-mail de envio (SMTP)

Sem SMTP o instalador não continua, porque sem e-mail não há recuperação de
senha, boas-vindas nem alertas. Use um serviço de envio transacional. Brevo,
Resend, Amazon SES e Zoho funcionam; os dois primeiros têm plano gratuito para
começar.

1. Crie a conta e adicione o seu domínio.
2. Copie para o DNS os registros que o serviço pedir (SPF, DKIM e, se houver,
   DMARC). Sem eles, os e-mails caem no spam.
3. Anote:
   - **servidor SMTP** (ex.: `smtp-relay.brevo.com`);
   - **porta** (587);
   - **usuário** e **senha SMTP**;
   - **remetente** (ex.: `Bopra <nao-responda@seudominio.com.br>`).

## 5. Instalar na VPS

Entre na VPS por SSH e rode:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo apt-get install -y git openssl
git clone https://github.com/lucaszaous-creator/saniflow.git bopra
cd bopra
sudo infra/deploy/instalar.sh \
  --dominio seudominio.com.br \
  --email-operacao voce@seudominio.com.br \
  --smtp-host smtp-relay.brevo.com --smtp-porta 587 \
  --smtp-usuario USUARIO_SMTP --smtp-senha SENHA_SMTP \
  --smtp-remetente "Bopra <nao-responda@seudominio.com.br>" \
  --criar-conta voce@seudominio.com.br "Seu Nome" "Nome da Empresa"
```

O instalador:

- gera e guarda as senhas e chaves em `/etc/bopra`;
- publica o site com o domínio, as canônicas, o sitemap e a liberação de indexação;
- sobe o banco, aplica as migrações, sobe a API e o proxy com HTTPS (Let's Encrypt);
- confere o site, o portal e a API pelo HTTPS;
- cria a sua organização e mostra o link do convite (também enviado por e-mail);
- agenda o backup diário.

Ao final, abra o link do convite, escolha a sua senha e o portal já entra. O
convite vale 7 dias e só uma vez; se vencer, rode o instalador de novo. Ver o
convite chegar na sua caixa prova que o e-mail está saindo. Para trazer a equipe,
use **Equipe e membros → Convidar pessoa**: cada pessoa recebe o próprio link.

**Guarde fora da VPS** (gerenciador de senhas ou outro computador) uma cópia de
`/etc/bopra/segredos.env`. Sem ele não dá para restaurar os backups.

## 6. Pagamentos (Stripe)

1. Crie a conta em stripe.com e conclua a ativação (dados da empresa e conta
   bancária). Até a ativação, só a chave de teste funciona.
2. No painel da Stripe, abra **Desenvolvedores > Chaves de API** e copie a
   **chave secreta** (`sk_live_...`). Para ensaiar antes, use a de teste (`sk_test_...`).
3. Na VPS:

   ```bash
   sudo infra/deploy/configurar-pagamento.sh
   ```

   Cole a chave quando ele pedir. O script cria, na sua conta Stripe:
   - os planos Essencial (R$ 99), Profissional (R$ 249) e Rede (R$ 599), mensais
     e com opção em dólar;
   - o webhook para `https://api.seudominio.com.br/v1/stripe/webhook`;
   - o portal do cliente, para trocar de plano, atualizar o cartão e cancelar.

   Depois ele reinicia a API. Pode rodar de novo quando quiser, por exemplo ao
   trocar a chave de teste pela de produção.
4. No portal, abra **Assinatura** e confira os três planos.

## 7. Buscadores e assistentes de IA

```bash
cd ~/bopra
sudo docker run --rm -v "$PWD:/repo" -w /repo node:22-alpine \
  node ferramentas/avisar-buscadores.mjs --chave "$(sudo grep INDEXNOW_KEY /etc/bopra/segredos.env | cut -d= -f2)"
```

Isso avisa o Bing e os parceiros do IndexNow; o ChatGPT e o Copilot buscam pelo
índice do Bing. Depois, cadastre o domínio no **Google Search Console** e no
**Bing Webmaster Tools** e envie `https://seudominio.com.br/sitemap.xml`.

## 8. Dia a dia

| Tarefa | Comando |
| --- | --- |
| Atualizar o sistema depois de um merge na main | Automático pelo workflow Deploy (seção 9). À mão: `cd ~/bopra && git pull && sudo infra/deploy/instalar.sh --dominio seudominio.com.br --email-operacao voce@seudominio.com.br` (mantém senhas, SMTP e Stripe) |
| Backup manual | `sudo infra/deploy/backup.sh` (o diário roda sozinho às 03:17) |
| Restaurar um backup | `sudo infra/deploy/restaurar.sh /var/backups/bopra/ARQUIVO.dump` |
| Ver o que a API está fazendo | `sudo docker compose --env-file /etc/bopra/deploy.env -f infra/deploy/compose.yaml logs -f api` |
| Criar a conta de um cliente (organização + convite da primeira RT) | `sudo infra/deploy/instalar.sh --dominio ... --email-operacao ... --criar-conta email "Nome" "Empresa"` |
| Criar a conta de um cliente de outro país | `... --criar-conta email "Nome" "Empresa" --pais CL` (idioma segue o país; `--idioma pt-BR` muda o padrão). Países: `api/src/paises.js` |

Copie a pasta `/var/backups/bopra` para fora da VPS com frequência, por exemplo
no armazenamento de objetos do próprio provedor.

## 9. Deploy automático

O workflow **Deploy** (`.github/workflows/deploy.yml`) põe a main no ar sozinho:
quando a Verificação termina verde num push para a main, ele entra na VPS por SSH,
avança o repositório até aquele commit e roda o mesmo `instalar.sh` da seção 8.
Depois confere o site, o portal e a API no ar. Também dá para rodar à mão em
**Actions > Deploy > Run workflow**.

Para ligar, uma vez:

1. Na VPS, crie uma chave só para o deploy e autorize-a:

   ```bash
   ssh-keygen -t ed25519 -N "" -C deploy-github -f ~/.ssh/deploy-github
   cat ~/.ssh/deploy-github.pub >> ~/.ssh/authorized_keys
   ```

2. Ainda na VPS, copie a chave privada e a chave do servidor:

   ```bash
   cat ~/.ssh/deploy-github
   ssh-keyscan -t ed25519 localhost | sed "s/^localhost/IP-DA-VPS/"
   ```

   Troque `IP-DA-VPS` pelo IP. Depois apague a cópia da chave privada da VPS
   (`rm ~/.ssh/deploy-github`): ela só precisa ficar no GitHub.

3. No GitHub, em **Settings > Secrets and variables > Actions**, crie:

   | Segredo | Valor |
   | --- | --- |
   | `BOPRA_SSH_HOST` | o IP da VPS |
   | `BOPRA_SSH_USUARIO` | o usuário do SSH (ex.: `root`) |
   | `BOPRA_SSH_CHAVE` | a chave privada inteira do passo 2 |
   | `BOPRA_SSH_KNOWN_HOSTS` | a linha do `ssh-keyscan` do passo 2 |
   | `BOPRA_DOMINIO` | o domínio, ex.: `bopra.com.br` |
   | `BOPRA_EMAIL_OPERACAO` | o mesmo e-mail da instalação |
   | `BOPRA_PASTA` | opcional, se o repositório não estiver em `~/bopra` |

O deploy só avança o repositório (`git merge --ff-only`): se alguém tiver
mudado arquivos à mão na VPS, ele para com erro em vez de apagar a mudança.

## O que os e-mails fazem

| E-mail | Quando sai | Para quem |
| --- | --- | --- |
| Redefina sua senha | Pedido em "Esqueci minha senha" | Quem pediu |
| … convidou você para … no Bopra | A gestão convida alguém (ou reenvia o convite) em Equipe e membros; a organização nova recebe o da primeira responsável técnica | A pessoa convidada (link de uso único, 7 dias) |
| Alerta de temperatura | Leitura fora da faixa do equipamento, sem ação corretiva, em até 1 minuto | RT e nutricionistas da organização |
| Validades do dia | Uma vez por dia, a partir das 7h (Brasília), se houver lote vencendo até amanhã ou vencido | RT e nutricionistas da organização |

Para desligar os alertas, acrescente `NOTIFICACOES=false` em `/etc/bopra/api.env`
e rode o instalador de novo.

## Antes de vender

- **Privacidade e termos de uso:** as páginas já existem em português e espanhol (`site/privacidade.html`, `site/termos.html`, `site/es/privacidad.html`, `site/es/terminos.html`), sem nenhum dado pessoal seu. Faltam os dados **da empresa**, que só você tem:
  - razão social, CNPJ e endereço da sede, e a cidade do foro;
  - se haverá encarregado de dados (DPO) nomeado; hoje o canal é o e-mail de contato;
  - os prazos que escrevi e você precisa aprovar ou trocar: aviso de 30 dias antes de reajuste, sem reembolso proporcional do mês corrente, responsabilidade limitada ao valor pago nos últimos 12 meses, resposta a pedidos de titulares em até 15 dias, registros de acesso guardados por 6 meses e backups por 14 dias.

  Peça a revisão de um advogado antes de vender.
- **Normas:** os textos e prazos da RDC 216 no sistema precisam da revisão de um profissional habilitado. A lista está em `docs/regras-de-dominio.md`.
- **Aplicativos nas lojas:** dependem da conta Google Play e da conta Apple Developer. A conta Apple exige o número D-U-N-S, que leva de uma a duas semanas. O portal web funciona sem eles.
