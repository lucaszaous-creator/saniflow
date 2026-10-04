# Avaliação da cliente na Vercel

Importe o repositório `lucaszaous-creator/saniflow` na Vercel com a branch `main`, Root Directory na raiz do repositório e Framework Preset `Other`. O `vercel.json` define o build Node sem instalação de dependências e publica somente `dist/vercel`. Não configure variáveis da API, Supabase, Stripe ou chaves privadas para esta demonstração.

O `vercel.json` seleciona explicitamente um único builder `@vercel/static-build`, com o `package.json` da raiz e saída `dist/vercel`. Essa seleção impede a detecção automática da pasta `api/` como funções serverless; definir somente o diretório de saída ou gerar a Build Output API não impede essa detecção. O builder usa o script `vercel-build`, sem dependências, com Node 22.

O build `node ferramentas/build-vercel.mjs` copia somente o site para `dist/vercel`, exclui a marca/vídeo anterior e ativa a demonstração no arquivo gerado `deployment.js`. Também gera `.vercel/output/config.json` e `.vercel/output/static` conforme a Build Output API v3, declarando zero Functions. O código fonte usado em localhost permanece com a API habilitada. O domínio atribuído pela Vercel permite compartilhar a apresentação sem comprar domínio próprio.

Na versão publicada, a cliente entra no espaço demonstrativo sem informar senha, pode navegar pelas áreas, testar os formulários demonstrativos, filtros, exportações e interações do Broto. Alterações da prévia ficam no navegador; não são uma organização real, nem são compartilhadas entre dispositivos. Nenhuma assinatura é cobrada. Login, recuperação e cadastro de membros com conta real continuam dependentes da API. Recursos que ainda não têm execução demonstrativa indicam isso na interface.

Roteiro sugerido: página inicial e planos; portal/visão geral; unidades; registros de temperaturas e lotes; visitas e plano de ação; relatórios; equipe; Broto no celular. Registrar o que a cliente aprova, o que não entende e o que precisa para começar a usar.

Esta configuração prepara a publicação, mas não cria projeto na Vercel nem publica por conta própria. Se já houver integração Git, a atualização da main pode disparar o deploy configurado pela conta. A implantação completa da API e dos serviços operacionais está documentada em `infra/deploy/README.md`.

Referência: [configuração oficial da Vercel](https://vercel.com/docs/project-configuration/vercel-json).
Formato do deployment: [Build Output API](https://vercel.com/docs/build-output-api).

Validação em 04/10/2026: os três testes de empacotamento passaram e estão no CI. A saída foi servida sozinha em `127.0.0.1:4180`, sem proxy da API: a entrada não apresentou campos de senha, a navegação abriu o painel e foi possível cadastrar uma unidade fictícia. Após recarregar a página, o cadastro permanecia no navegador. As dicas do Broto acompanharam a área de unidades. Evidência em `docs/rebranding-bopra-2026-10-04/vercel-demonstracao.jpg`.
