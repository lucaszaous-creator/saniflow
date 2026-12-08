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

O passo a passo completo, da ativação da conta à compra real de conferência, está
em **[stripe-producao.md](stripe-producao.md)**. Em resumo:

1. Ensaio com a chave de teste (`sk_test_...`), sem cobrança:

   ```bash
   sudo infra/deploy/configurar-pagamento.sh --teste
   ```

2. Produção, depois de ativar a conta, com uma **chave restrita**
   (`rk_live_...`) que tenha as permissões listadas em `stripe-producao.md`:

   ```bash
   sudo infra/deploy/configurar-pagamento.sh
   ```

O script cria ou reaproveita, na sua conta Stripe, os planos Essencial (R$ 99),
Profissional (R$ 249) e Rede (R$ 599), mensais e com opção em dólar; o webhook
para `https://api.seudominio.com.br/v1/stripe/webhook` com os eventos que a API
trata; e o portal do cliente (troca de plano, cartão, faturas e cancelamento no
fim do período). A chave e o segredo do webhook vão para `/etc/bopra/pagamento.env`
sem aparecer na tela. Depois ele reinicia a API. Rodar de novo é seguro.

No portal, abra **Assinatura** e confira os três planos.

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
| Conferir a produção (serviços, HTTPS, API, backups e ensaio de restauração) | `sudo infra/deploy/conferir-producao.sh` (seção 10) |
| Ensaiar a restauração de um backup sem tocar na produção | `sudo infra/deploy/restaurar.sh --ensaio /var/backups/bopra/ARQUIVO.dump` |
| Restaurar um backup (substitui os dados atuais) | `sudo infra/deploy/restaurar.sh /var/backups/bopra/ARQUIVO.dump` |
| Ver o que a API está fazendo | `sudo docker compose --env-file /etc/bopra/deploy.env -f infra/deploy/compose.yaml logs -f api` |
| Criar a conta de um cliente (organização + convite da primeira RT) | `sudo infra/deploy/instalar.sh --dominio ... --email-operacao ... --criar-conta email "Nome" "Empresa"` |
| Criar a conta de um cliente de outro país | `... --criar-conta email "Nome" "Empresa" --pais CL` (idioma segue o país; `--idioma pt-BR` muda o padrão). Países: `api/src/paises.js` |
| Homologação com dados fictícios (mesma VPS, banco e subdomínio próprios) | Actions → **Homologação** → Run workflow (`recriar`, `atualizar`, `conferir` ou `desligar`). Passo a passo: `infra/homologacao/README.md` |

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

## 10. Conferência da produção

O workflow **Conferência da produção** (`.github/workflows/conferencia-producao.yml`)
roda esta conferência na VPS sozinho, pelo mesmo SSH do Deploy: depois de cada
deploy que deu certo, toda segunda-feira às 08:23 (Brasília) e com
**Actions > Conferência da produção > Run workflow**. O resultado sai no resumo
da execução, e o workflow fica vermelho se algum item falhar.

Para rodar à mão, na VPS:

```bash
cd ~/bopra
sudo infra/deploy/conferir-producao.sh
```

Ela só lê: não reinicia nada, não muda configuração e não toca no banco de
produção. Leva um ou dois minutos, a maior parte no ensaio de restauração. Cada
linha sai como `ok`, `aviso` ou `FALHA`, e o comando termina com erro se alguma
falhar.

| Parte | O que confere | Falha quando |
| --- | --- | --- |
| 1. Serviços | `postgres`, `api` e `proxy` rodando e saudáveis; reinícios desde que subiram; espaço em disco | Serviço parado ou doente; disco a 95% (aviso a 85%) |
| 2. HTTPS e certificados | O certificado do site, do portal e da API: nome, cadeia e validade; `https://api.../health`, `/ready`, o site e o portal | Certificado com menos de 14 dias (o Caddy renova a partir de 30; aviso abaixo de 25), que não confere ou ausente; API, site ou portal sem resposta |
| 3. Backups | Backup diário agendado; o mais novo em `/var/backups/bopra` com menos de 26 horas e não vazio; quantos estão guardados; erro no log do backup; `segredos.env` presente | Sem backup, backup velho ou vazio, agendamento ausente, `segredos.env` ausente |
| 4. Ensaio de restauração | Restaura o backup mais novo num banco descartável (`bopra_ensaio_<data>`) no mesmo PostgreSQL, compara tabelas, contas e organizações com o banco atual, mostra quanto tempo levou e apaga o banco de ensaio | O arquivo não restaura ou volta sem contas ou sem organizações |

O ensaio é o `restaurar.sh --ensaio`, que dá para rodar sozinho com qualquer
arquivo. Ele recusa se o disco não tiver espaço para uma cópia do banco. O tempo
do ensaio é uma boa estimativa de quanto uma restauração de verdade deixaria o
sistema fora do ar.

Ajustes, se precisar: `--sem-ensaio` pula a parte 4; `BOPRA_BACKUP_MAX_HORAS`,
`BOPRA_CERT_MIN_DIAS` e `BOPRA_BACKUP_DIR` mudam os limites e a pasta.

O que a conferência não vê, e fica com você: a cópia dos backups e do
`/etc/bopra/segredos.env` **fora** da VPS, a entrega real dos e-mails (veja se o
convite e o "Validades do dia" chegam) e o painel da Stripe.

O CI roda a mesma conferência a cada mudança na instalação (job "Instalação na
VPS (pagamento, backup e restauração)"), inclusive provando que ela reprova um
backup de 3 dias.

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

Cada item tem um roteiro curto. Na ordem:

1. **Termos das páginas legais** ([dados-da-empresa.md](dados-da-empresa.md)):
   as quatro páginas estão completas, sem dado da empresa a preencher. Aprove ou
   troque os prazos da tabela de lá: 30 dias de aviso antes de reajuste, sem
   reembolso proporcional, limite de responsabilidade de 12 meses, 15 dias para
   pedidos de titulares, registros de acesso por 6 meses, backups por 14 dias e a
   tolerância de 7 dias depois de um pagamento que falhou. Peça a revisão de um
   advogado.
2. **Normas:** a RT confere e assina o formulário
   [revisao-tecnica-rdc216.md](revisao-tecnica-rdc216.md), com cada regra, texto
   e prazo sanitário que o sistema usa e onde aparece.
3. **Impressora:** teste de campo com celular e impressora de verdade
   ([teste-de-impressora.md](teste-de-impressora.md)).
4. **Pagamentos em produção** ([stripe-producao.md](stripe-producao.md)): ativação
   da conta, chave restrita, `configurar-pagamento.sh` e uma compra real com
   reembolso.
5. **Aplicativos nas lojas** ([lojas/](lojas/README.md)): dependem da conta Google
   Play e da conta Apple Developer. A conta Apple exige o número D-U-N-S, que
   leva de uma a duas semanas. O portal web funciona sem eles.
6. **Conferência da produção** (seção 10) verde, com o ensaio de restauração.
