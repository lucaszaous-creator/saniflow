# Backup e recuperação antes da VPS

O ensaio usa PostgreSQL **real** em cluster descartável, todas as migrations do
projeto e fixtures de duas organizações. Faz `pg_dump -Fc`, cifra o dump junto
ao acervo privado, restaura com `pg_restore --single-transaction --exit-on-error`
em banco novo e compara todas as tabelas e os arquivos. Não restaura por cima do
servidor HTTP, de banco existente nem de acervo existente.

Evidência sanitizada: [backup-resultados.json](backup-resultados.json).
Status da primeira execução: **20/20 provas aprovadas no baseline anterior à
migration de acesso por assinatura de 04/10**. A rodada seguinte incluiu essa
migration e parou antes do hook porque o harness de domínio ainda não tinha
assinaturas vigentes explícitas para suas fixtures. É preciso repetir o comando
após ajustar essas fixtures legitimamente; este relatório não declara o schema
final aprovado enquanto essa reexecução não estiver registrada.
Dump, arquivos e chaves ficam em `tmp/`, ignorado pelo Git. O ensaio valida
roundtrip local; não mede tempo de recuperação/RPO da futura VPS nem realiza
restauração do Supabase gerenciado.

## Reexecutar o ensaio

Windows, com PostgreSQL 18 já instalado, Python e Node:

```powershell
python -X utf8 ferramentas/testar-postgres-local.py --output tmp/backup-restore-postgres.json --api-hook-sem-carga ferramentas/backup-hook.mjs --api-hook-timeout 600
```

Em Linux, use os binários da versão instalada, também para o hook:

```sh
SANIFLOW_BACKUP_PG_BIN=/usr/lib/postgresql/15/bin python ferramentas/testar-postgres-local.py --bin /usr/lib/postgresql/15/bin --output tmp/backup-restore-postgres.json --api-hook-sem-carga ferramentas/backup-hook.mjs --api-hook-timeout 600
```

O cluster e sua senha temporária são criados pelo harness existente; o cluster
é encerrado pelo harness ao terminar. O hook recusa conexão fora de
`127.0.0.1` e outro usuário que não seja `saniflow_test`. O backup fica cifrado
em `tmp/backup-drill-*/backup.sanibk`; a chave permanece em arquivo **separado**,
`recovery-key.bin`. Isso é para inspeção do ensaio, com dados fictícios. Para
produção, guardar chave no mesmo disco que o arquivo de backup não basta.

## Ferramenta reutilizável

[backup-local.py](../../ferramentas/backup-local.py) requer Python, Node e
clientes PostgreSQL compatíveis com o servidor. Informe conexões somente por
`PGHOST`, `PGPORT`, `PGUSER` e preferencialmente `PGPASSFILE` com acesso restrito.
Não passe senha/URL com credenciais na linha de comando. O programa não publica
saída SQL ou diagnóstico de clientes PostgreSQL em erros.

1. Pare a API, os workers e **todos os escritores** de banco e arquivos. Para
   storage externo, exporte os bytes privados com credencial restrita antes da
   janela de cópia. `--writes-paused` confirma essa responsabilidade do operador;
   a ferramenta não pausa serviços remotamente.
2. Use workspace com ACL privada e espaço para dump, ZIP temporário, arquivo
   cifrado e posterior restauração. O ZIP/dump temporário existe em texto claro
   durante o processamento e é removido em `finally`; interrupção brusca exige
   inspeção dos diretórios `*-staging-*`. Use disco cifrado na máquina de operação.
3. Gere uma chave criptograficamente aleatória de **32 bytes** num cofre externo.
   Não versione, não envie junto ao backup e não use chave hardcoded. Configure
   ACL restrita no arquivo quando precisar utilizá-lo; depois guarde no cofre.
4. Execute a cópia para um arquivo novo dentro do workspace e confirme o hash
   retornado. Guarde o identificador da versão/chave e o hash separadamente.

Exemplo de comando (caminhos e nomes devem corresponder ao ambiente):

```powershell
python ferramentas/backup-local.py create --bin "C:/Program Files/PostgreSQL/18/bin" --database saniflow --blobs "D:/private/storage-export" --archive "D:/private/backup-work/2026-10-04.sanibk" --workspace "D:/private/backup-work" --key-file "E:/recovery/backup-key.bin" --writes-paused
```

O arquivo usa **AES-256-GCM**, IV aleatório, tag de autenticação e manifesto
interno com SHA-256 e tamanho do dump e de cada blob. A chave não entra no ZIP.
Links, junctions, nomes inseguros, entradas duplicadas, traversal e arquivos não
declarados são recusados. O ZIP aceita até 100 mil entradas/20 GiB descompactados;
acervos maiores exigem particionamento planejado ou uma ferramenta apropriada.

## Restaurar sem afetar o ambiente em uso

Prepare um cluster isolado com PostgreSQL/extensões compatíveis e roles exigidas
pelas migrations. `pg_dump` de banco não inclui roles globais, configuração de
servidor, SMTP, chaves de assinatura Auth nem configurações do provedor. As
políticas e grants do banco são incluídas; as roles precisam existir no alvo.
`--no-owner` atribui os objetos ao operador de restauração; valide o dono de
funções `SECURITY DEFINER` e privilégios antes de promover. Não restaure um dump
PostgreSQL 18 em PostgreSQL 15; use clientes/alvo de versão compatível.

```powershell
python ferramentas/backup-local.py restore --bin "C:/Program Files/PostgreSQL/18/bin" --database saniflow_recovery_20261004 --blobs "D:/private/backup-work/restored-storage" --archive "D:/private/backup-work/2026-10-04.sanibk" --workspace "D:/private/backup-work" --key-file "E:/recovery/backup-key.bin"
```

A autenticação da cifra, manifesto, arquivos e hash do dump são verificados
**antes de criar o banco de destino**. Banco/acervo de destino existentes são
recusados. Se uma falha ocorrer após a criação do banco, o programa preserva o
destino para diagnóstico e não o apaga automaticamente. Não abra o aplicativo
contra esse destino: corrija a causa e escolha outro nome/diretório novo.

Antes de promover uma restauração, confira:

- Contagens e conteúdo de todas as tabelas, histórico e audit trail.
- Constraints, funções, policies, RLS e grants; contas sem identidade não devem
  ganhar acesso e uma organização não deve acessar unidades de outra.
- Cada caminho de objeto no banco versus bytes e hash do acervo restaurado,
  incluindo fotos e PDFs. O ensaio usa uma tabela de prova com FK composta para
  duas organizações; o storage SQL do harness não equivale à API Storage real.
- Login com sessão nova, permissões, download de arquivos, sincronização e
  geração de documentos. Estes testes na infraestrutura definitiva são uma etapa
  distinta do roundtrip SQL/arquivos local.

Após validação, configure a aplicação para o destino aprovado. Nunca promova
automaticamente uma restauração apenas porque `pg_restore` terminou.

## Rotina proposta para a implantação

Planejar uma janela diária de backup com escritores pausados e verificar cada
arquivo antes de reabrir o serviço. Guardar cópias cifradas em outro host/serviço,
com chave em cofre separado e acesso mínimo. Como proposta inicial: 7 diários,
4 semanais e 3 mensais, sujeita às obrigações e à retenção dos dados do produto.
Não foi criado agendamento no computador do usuário.

Fazer ensaio mensal em ambiente isolado e após mudanças de schema/armazenamento.
Medir duração de backup e recuperação no alvo real para definir RTO/RPO que
podem ser prometidos. Backup de banco/acervo não substitui custódia separada da
chave de assinatura Android, das credenciais SMTP/Auth/Stripe e da configuração
de implantação. Perder a chave AES significa perder a capacidade de restauração.
