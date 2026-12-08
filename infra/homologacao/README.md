# Homologação na mesma VPS da produção

Uma cópia do Bopra para testar com dados fictícios, em `https://homolog.DOMINIO`,
na mesma VPS da produção e sem colidir com ela.

## Como fica isolada

| Peça | Produção | Homologação |
| --- | --- | --- |
| Projeto Docker | `saniflow` | `saniflow-homolog` (`compose.yaml` daqui) |
| Portas 80/443 | Caddy da produção | nenhuma: o Caddy da produção ganha um bloco para o subdomínio e repassa |
| Entrada | `api.`, `app.` e o site | o `web` da homologação, publicado só em `172.31.50.1:5299`, o IP da ponte Docker da produção, que não é alcançável pela internet |
| Banco | PostgreSQL da produção, banco `bopra` | PostgreSQL próprio (outro container, volume `saniflow-homolog_postgres_data`), banco `bopra_homolog` |
| Configuração | `/etc/bopra` | `/etc/bopra-homolog` (senhas, chaves e e-mail próprios) |
| E-mail | SMTP de verdade | caixa de teste (Mailpit) em `https://homolog.DOMINIO/caixa/`, com usuário e senha; nada sai para a internet |
| Cobrança | Stripe | desligada; o plano da organização fictícia é uma assinatura simulada só no banco da homologação |
| Código | `~/bopra` (main) | `~/bopra-homolog`, qualquer branch |
| Buscadores | indexado | `X-Robots-Tag: noindex` e `robots.txt` fechado |

O Caddy da produção não reinicia: o bloco do subdomínio vai para
`/etc/bopra/caddy-extra/homologacao.caddy` e entra com `caddy validate` +
`caddy reload` pelo socket de administração dentro do container
(`unix//config/caddy-admin.sock`, sem porta). Antes de cada troca, o bloco
anterior vai para `/etc/bopra-homolog/borda-copias/`; se o Caddy recusar o
novo, o anterior volta.

O Caddy da produção roda num container, e o `127.0.0.1` da máquina não é o
dele. Por isso a homologação escuta no IP da ponte da rede da produção, e não
em `127.0.0.1`.

## Travas do `homologacao.sh`

- Recusa rodar se o projeto do compose não for `saniflow-homolog` ou se o banco
  não terminar em `homolog`, e também a partir do checkout da produção.
- Recusa um domínio da produção como subdomínio da homologação.
- Antes de subir: precisa de pelo menos 900 MB de memória disponível
  (`BOPRA_HOMOLOG_MEM_MIN_MB`), 3 GB livres e disco abaixo de 85%. A
  homologação tem limites pequenos (API 384 MB, PostgreSQL 320 MB, web e caixa
  96 MB cada).
- Antes e depois: a produção responde 200 em API, site e portal, e nenhum
  container dela reiniciou. Se mudou, o script para com erro.
- A conferência prova que o banco é outro (identificador do cluster
  diferente do da produção) e que a porta não está em `0.0.0.0`.

## Ações

| Ação | O que faz |
| --- | --- |
| `recriar` | Zera a homologação (banco incluído), sobe a versão do checkout e cria a organização fictícia "ProActive Homologação", com o convite da gestora na caixa de teste. `--plano rede` (padrão) cabe os quatro perfis; `--plano essencial` é o que um cliente novo tem na avaliação (1 unidade, 3 membros). |
| `atualizar` | "Só código": backup do banco da homologação em `/var/backups/bopra-homolog` (guarda os 10 últimos), troca a aplicação, aplica as migrações e mantém os dados de teste. |
| `conferir` | Só lê: produção e homologação respondendo, bancos distintos, porta interna. |
| `desligar` | Tira o subdomínio do Caddy (reload) e para a homologação. Os dados ficam no volume até o próximo `recriar`. |

## Ligar pela primeira vez

1. Merge na main: o deploy automático leva à produção o Caddy com o socket de
   administração e a pasta de blocos extras. Esse deploy recria o proxy, como
   todo deploy já faz. Depois disso, a homologação não reinicia mais nada.
2. DNS: registro A (e AAAA, se a VPS tiver IPv6) de `homolog.DOMINIO` para o IP
   da VPS. O certificado sai sozinho pelo Caddy da produção.
3. GitHub, Settings → Secrets and variables → Actions → New repository secret
   (ao lado dos segredos do deploy): `BOPRA_HOMOLOG_CAIXA_SENHA`, com 12
   caracteres ou mais. É a senha da caixa de teste (usuário `homologacao`).
4. Actions → **Homologação** → Run workflow → `recriar`, com a branch.
   O workflow roda o script na VPS e depois o roteiro global daqui. O
   resultado sai no resumo da execução.

Sem o GitHub, na VPS:

```bash
git clone ~/bopra ~/bopra-homolog
```

```bash
cd ~/bopra-homolog && sudo env BOPRA_RAIZ_PRODUCAO="$HOME/bopra" infra/homologacao/homologacao.sh recriar --dominio homolog.bopra.com.br
```

## Roteiro global

`roteiro-global.cjs` usa os quatro perfis, cada um num navegador próprio,
entrando pelo convite de verdade recebido na caixa de teste:

- **Gestora (responsável técnica):** cadastra duas unidades, um equipamento,
  uma medição fora da faixa (e recebe o alerta por e-mail), um produto e um
  check-in. Convida os outros três pela tela e abre as 23 áreas.
- **Nutricionista:** vê as duas unidades, tem Equipe e Unidades, cadastra uma
  unidade e registra uma ocorrência.
- **Equipe da cozinha:** vê só a unidade liberada, só as áreas dos módulos
  dela e registra uma medição. A API recusa o cadastro de unidade por perfil.
- **Cliente:** vê só a unidade liberada. Nenhuma área tem botão de criar e a
  API recusa a gravação.

Rode logo depois do `recriar`, porque o convite da gestora é de uso único:

```bash
HOMOLOG_URL=https://homolog.bopra.com.br HOMOLOG_CAIXA_SENHA='senha da caixa' node infra/homologacao/roteiro-global.cjs
```

Testes de carga e de ataque vão só para a homologação. Ela divide a máquina:
acompanhe memória e CPU da produção enquanto rodam.

## Teste local

Ao lado do `infra/deploy/instalar.sh --teste-local`, com
`homolog.bopra.localhost`:

```bash
infra/homologacao/homologacao.sh recriar --teste-local
```

O CI faz isso no job "Instalação na VPS (homologação ao lado da produção)".
