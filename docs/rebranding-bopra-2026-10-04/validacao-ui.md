# Validação local da Bopra e do Broto

Data: 04/10/2026. Site e portal em localhost:4173, API em localhost:8080. Dados fictícios; não é validação de produção.

## Verificação manual no navegador

- Landing, login e portal exibem Bopra, o novo b com folha e o Broto.
- Login local com a conta de teste abriu Equipe e membros; dados existentes permaneceram disponíveis.
- O painel do Broto em Equipe mostrou dicas para pessoas e acessos; o atalho Gerenciar unidades abriu a rota real `#units`.
- O atalho Conhecer os planos na landing abriu `#planos` e fechou o painel.
- Mandar um oi mostrou a pose de comemoração e a mensagem de saudação; a imagem retorna à pose original.
- Pausar movimento alterou a preferência. Escape fechou as dicas e devolveu o foco ao botão do Broto. Movimento reativado após o teste.
- No viewport 428 × 926, correspondente à proporção do iPhone 13 Pro Max, não houve rolagem horizontal no portal.
- Arrastar o personagem mudou sua posição sem abrir o painel acidentalmente. Posição e preferência sobreviveram ao recarregamento.
- Encontrado e corrigido overflow do painel após arrastar: antes, sua borda direita chegava a 464 em uma tela de 428. Na revisão corrigida, o painel ocupou x=14 a 334, dentro da tela. O viewport de teste foi restaurado ao padrão.
- A prévia HTML iOS inicialmente foi bloqueada pela política de frames. Após a exceção limitada ao arquivo público `mobile-preview.html` e o reinício do servidor, a prévia carregou, com marca Bopra, visitas e navegação. A identificação ilustrativa e fictícia permanece explícita.

## Persistência do servidor local

Servidor reiniciado apontando para a mesma fixture `tmp/localhost/redesign-state.json`, usando o alias `BOPRA_LOCAL_STATE_PATH`. SHA-256 do arquivo antes e imediatamente depois do reinício: `2f9f201a0a46cf4dbd7ef99a51a3b8244f359a9ac5483ee4a8638b55f16b816d`. Nenhum reset da fixture foi realizado. Chaves privadas da caixa de e-mail e das métricas permanecem fora dos artefatos públicos.

## Conferências do código

Conferências locais `conferir-layout`, `conferir-design`, `conferir-espelho`, `conferir-swift` e `conferir-kotlin`: aprovadas. São verificações estáticas e não substituem execução nativa. A conferência do Swift cobriu 83 arquivos; Kotlin, 146. A verificação de design manteve 20 cores, três raios e três famílias consistentes.

Resultados de testes API, Android e release estão nos documentos da equipe e no mapa `../marca-bopra.md`. Nova marca iOS ainda requer build/teste em macOS. Pacotes Android release sem assinatura não estão prontos para envio à Play Store. A configuração Caddy precisa ser validada em ambiente com seu executável.

## Artefatos

- `site-bopra-broto.jpg`: captura real da landing com a nova marca e o painel do Broto.
- `../preparacao-local/bopra-home.png`: captura Android real, com dados de demonstração, feita pelo agente mobile.
- `../../site/brand/README.md`: identidade, arquivos de imagem e prompts completos do mascote.

Nenhum domínio foi adquirido, nenhum aplicativo publicado e nenhum serviço em produção alterado.
