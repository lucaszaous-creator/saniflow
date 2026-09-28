# PDFs do acervo

O portal permite cadastrar documentos com título, categoria, emissão e vencimento
opcional. Nos detalhes, é possível criar outra versão, preservando o registro
anterior, e anexar um PDF ao registro. Cada versão tem seu próprio identificador
e arquivo. A listagem identifica versões anteriores e vencimentos nos próximos
30 dias. O usuário
precisa de permissão de escrita no módulo Documentos da unidade. O upload aceita
até 10 MB e a API confere a assinatura inicial `%PDF-`. Essa checagem identifica o
formato; não é análise de conteúdo nem antivírus.

## Armazenamento

Aplique a migração `20260928000000_document_storage.sql` após a fundação de segurança.
Ela cria o bucket privado `saniflow-documentos`, com leitura e inserção protegidas
por RLS. Os caminhos seguem `organizacao/unidade/documento/identificador.pdf`.
Cada upload recebe outro identificador; não há permissão de sobrescrever ou apagar
objetos pelos clientes.

O upload retorna o caminho, que o portal vincula ao registro por uma alteração
versionada dos campos `arquivoCaminho` e `arquivoNome`. A alteração entra na trilha.
Se o vínculo falhar por conflito, o arquivo fica sem referência e não pode ser
lido pelas políticas do cliente. A limpeza desses arquivos órfãos ainda precisa
de uma rotina administrativa. Versões anteriores ficam preservadas no Storage;
a interface atual disponibiliza apenas o arquivo vinculado ao registro corrente.

## Download

`POST /v1/portal/documentos/:id/download` consulta o registro com a sessão da conta
e gera um link de download válido por 60 segundos. O endpoint exige origem do
portal e CSRF. Bucket e caminho não são aceitos do navegador. A política de leitura
confere que o caminho é exatamente o vinculado ao documento acessível pela conta.
Um link já emitido continua utilizável até expirar, mesmo se a permissão mudar.
Não há token de sessão no link, mas ele concede acesso temporário ao arquivo.

O portal recebe a URL e apresenta um link para baixar o PDF. O download é servido
pelo Storage, usando o contrato oficial de
[URLs assinadas](https://supabase.com/docs/reference/javascript/file-buckets-createsignedurl).

## Android e consulta offline

O Android usa `GET /v1/documentos/:id/arquivo` com bearer da conta. A API consulta
o registro com RLS e transmite o PDF, sem entregar uma URL de Storage ao aplicativo.
A resposta inclui a revisão SHA-256 do caminho; o app compara com seu snapshot
antes de guardar o arquivo. Se o vínculo tiver mudado, exige atualização do acervo.

A migração Room 7 guarda `arquivoCaminho`. Os PDFs ficam no diretório privado
`documentos/conta/documento/revisao.pdf`, com escrita atômica, separados por conta.
Depois do primeiro download, a mesma revisão abre offline. O aplicativo verifica
que a conta, a unidade e o documento ainda correspondem aos dados locais antes
de abrir um leitor externo com uma permissão temporária via FileProvider.
As cópias locais permanecem no aparelho ao sair; não são acessíveis pela interface
de outra conta. Revogações feitas no servidor são refletidas após sincronização;
o acesso offline usa o último cadastro autorizado disponível no aparelho.

## Estado

Implementado no código e com sintaxe JavaScript conferida. Upload, políticas RLS,
isolamento entre contas e expiração ainda precisam ser verificados no Supabase.
Nenhum arquivo real foi enviado durante a implementação. O Android com download
e cache compilou; consulta em aparelho, comportamento offline e integração com
Storage ainda precisam de validação no ambiente configurado.
