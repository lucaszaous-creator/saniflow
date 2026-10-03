# Validação dos arquivos de documento

O upload autenticado do Storage começa em quarentena. Uma aprovação privada do servidor é necessária antes de leitura, download ou URL assinada, inclusive se o usuário enviar o arquivo diretamente ao Supabase e vincular seu caminho ao documento.

O servidor valida um PDF de até 10 MB em um worker com prazo e memória limitados, envia os bytes a um caminho aleatório imutável e então registra o SHA-256 desses mesmos bytes. Somente a role `saniflow_document_validator` executa o RPC de aprovação. Ela não lê ou escreve tabelas diretamente e não tem superusuário ou bypass de RLS. A aprovação confirma a identidade autenticada, o `session_id` do JWT verificado ainda presente em `auth.sessions`, a permissão de escrita na unidade, o documento, o tenant e a existência do objeto. A leitura também exige o caminho aprovado vinculado ao registro e a autorização da conta que consulta.

Configure `DOCUMENT_DATABASE_URL` fora do Git com o usuário dedicado. A migration cria a role como `NOLOGIN`; habilitar o login e definir uma senha gerenciada é uma etapa operacional. Em produção a conexão verifica TLS e aceita `DOCUMENT_DATABASE_CA_PEM` se a CA precisar ser fornecida. O DSN não aceita parâmetros que substituam usuário, SSL ou opções de sessão. Sem esse backend configurado, o envio pela API deve responder indisponível antes de criar objetos.

Os clientes não têm UPDATE ou DELETE nos objetos. Essa imutabilidade é necessária para impedir que alguém substitua bytes depois da aprovação. Políticas adicionais que concedam essas operações no bucket devem ser recusadas na revisão do ambiente. O operador tem responsabilidade de não substituir um objeto aprovado por meios administrativos.

## Limites e manutenção

Um trigger no banco limita cada tenant a 100 objetos e 1 GiB no bucket `saniflow-documentos`. Inclui versões antigas, arquivos não vinculados e tentativas diretas não aprovadas. O limite usa trava por tenant para impedir que inserções simultâneas ultrapassem a cota. Metadados de tamanho ausentes ou inválidos contam como 10 MB. O limite por arquivo do bucket continua sendo 10 MB.

Essa cota inicial é uma decisão explícita e precisa ser dimensionada por plano antes da produção. O usuário não pode apagar evidências aprovadas por conta própria. Objetos abandonados exigem limpeza operacional: identificar objetos sem aprovação e sem vínculo depois de um período de retenção acordado; conferir que não há envio em andamento; remover com acesso administrativo. Um envio validado cuja aprovação falhe também fica inacessível e conta nessa cota. Ainda falta automatizar a limpeza e monitorar espaço/cotas.

Objetos já existentes antes da migration perdem acesso até serem baixados, validados e aprovados por um processo confiável. Nunca crie aprovações retroativas somente pelo nome ou MIME. Os testes locais do PostgreSQL verificam políticas e permissões; o comportamento do HTTP Storage real e de URLs assinadas deve ser repetido com o stack Supabase completo antes de publicar.

A migration `20261003006000_active_sessions.sql` exige uma sessão Auth ainda existente e não vencida nos helpers de permissão, nas políticas restritivas de tabelas e nos RPCs de dados. Quando logout remove essa sessão, o JWT antigo perde acesso ao banco e ao Storage mesmo que sua assinatura criptográfica e `exp` ainda sejam válidos. O teste com Auth real precisa confirmar que o logout do ambiente remove as sessões conforme o escopo solicitado.
