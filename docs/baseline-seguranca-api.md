# Linha de base de segurança do Bopra

## Estado atual

O site institucional e a demonstração comercial são estáticos. `site/portal/` tem uma prévia
separada com registros fictícios e um caminho de conta que chama `api/src/server.js`: autentica
com cookies host-only `HttpOnly`, `Secure` e `SameSite`, aplica token CSRF nas operações web e
consulta uma projeção dos registros sincronizados. O navegador não recebe tokens. A API oferece
uma rota para alteração única com cookie, origem/CSRF, versão e auditoria atômica; a interface
expõe gravações selecionadas, incluindo etapas de ação corretiva vinculadas à NC. A migration
valida os estados e as evidências de execução/verificação e exige perfil técnico para confirmar
eficácia. Convites ainda não foram habilitados. PDFs do acervo e evidências JPEG de visitas
têm fluxo implementado com Storage privado, validados com Storage local real; homologação em campo e implantação pendentes.
O botão “Explorar espaço demonstrativo” cria apenas uma
marca temporária em `sessionStorage`; alterações da prévia ficam em `localStorage` neste navegador
e não representam conta ou persistência real.

`api/` implementa as rotas de autenticação móvel, renovação de sessão, sincronização e portal com
uma chave pública do Supabase e o JWT de cada usuário; recusa chave `service_role`. A migração
`infra/supabase/migrations/20260927000000_security_foundation.sql` prepara organizações,
associações, registros versionados, RLS e trilha append-only. Esses arquivos não foram aplicados
a um projeto Supabase nem implantados. A primeira configuração de conta/organização continua sendo
manual. A recuperação de senha já tem fluxo no portal/API, com configuração de
SMTP e template ainda necessária; não há cadastro público de organização.

### Verificação local em 03/10/2026

No checkpoint `8d39d8a`, o CI PostgreSQL 15.19/Linux com 2 CPUs passou
em **252 verificações SQL e 64 casos HTTP/PG**. A carga mista usou 20 organizações,
200 unidades, 100 mil registros e 50 usuários (17 nutricionistas, 17 clientes,
16 cozinha). p95 SQL: 1777/1814 ms; HTTP: 3558 ms, dentro dos alvos de 2 s/5 s.
Não foram detectados erros, vazamentos ou divergência financeira/nutricional.
Auth/PostgREST são simulados nesse benchmark. Os registros de carga são
principalmente insumos; capacidade da VPS, escrita prolongada e anexos não estão homologados.

Na comparação com o mesmo código/hardware/dataset, o medidor legado marcou
p95 SQL 2017,960 ms na primeira fase (17,960 ms acima do alvo) e 1723,823 ms
na fase aquecida. A alteração da verificação JSON do harness não é ganho de
desempenho do produto; primeira rodada não significa cache frio de disco.

Separadamente, Supabase completo **em localhost no Linux do CI** passou em
**70 cenários**, incluindo GoTrue/PostgREST/Storage reais e Ktor Android obrigatório,
JPEG/PDF, isolamento, conflitos, refresh, revogação e gravação do portal. Sucesso
Ktor exige 1 teste/0 skips pelo guard versionado; o JUnit bruto não foi exportado.
Android e SwiftUI compilaram; SwiftUI 43, SwiftKit 161 e Kotlin core 195 testes passaram.
OSV consultou 130 coordenadas Maven sem achados; Trivy API/Caddy teve 0 HIGH/CRITICAL,
com filtro restrito a essas severidades. Keychain real, câmera, impressoras,
distribuição assinada, SMTP e implantação exigem homologação. Nenhum Supabase remoto foi alterado.

Evidências: `docs/auditoria-producao-2026-10-03/rodada-19/ci8d39d8a/`.
O relatório registra os 19 controles, 36 achados e gates externos; Jev final
sustentou os 7 diagnósticos, com confiança de 86–95%, sem comprovar 90% em tudo.

Consulte a [auditoria e evidências](auditoria-producao-2026-10-03/relatorio.html).

Os aplicativos Android e iOS têm telas de entrada com e-mail e senha e validação local dos
campos; os contratos móveis de autenticação e sincronização existem no código da API, mas não
estão disponíveis em produção. A entrada de demonstração existe só nos builds de teste (debug no Android, Debug no iOS;
a versão das lojas não a tem), é separada, rotulada e não armazena credenciais no cofre do aparelho. No Android, o worker captura
uma credencial validada por sessão, validade e identidade; o iOS bloqueia a demonstração e token
vazio e confere validade e identidade da credencial antes do envio. Essas proteções locais não substituem
autenticação e autorização no servidor. A sincronização iOS registra e agenda tarefas de fundo;
o sistema decide quando executá-las, e o fluxo ainda exige homologação em aparelho.
A landing importa as fontes pelo Google Fonts e não possui formulário de cadastro, upload
ou sessão web.

No Android, uma entrada autenticada chama `GET /v1/sincronizacao/snapshot` com bearer e importa a
carga em uma transação Room. O WorkManager atualiza a carteira a cada quinze minutos com rede e
após envios de alterações, preservando linhas com alterações ainda pendentes. A demonstração usa o
banco legado separado; contas reais usam um arquivo Room por UUID e mantêm seus dados offline ao
sair. O iOS também baixa e importa snapshots no SwiftData por conta, preservando alterações
pendentes. Android e iOS propagam a versão lida do servidor nas atualizações; updates
sem versão base são recusados. Ambos importam fichas técnicas e insumos; anexos binários
ainda não são baixados pela projeção móvel. A rota e o banco não foram implantados, então esses contratos ainda
precisam ser verificados no ambiente Supabase antes do uso real.

No Android, o perfil `CLIENTE` é consultivo: repositórios e serviços verificam que a sessão ativa
está autenticada e não é somente leitura antes de gravar registros de operação ou enfileirar
impressão, sem confiar no perfil fornecido por uma tela. Leituras permanecem disponíveis. O
repositório permite exportação de dossiê e a trilha dessa exportação para uma sessão autenticada,
inclusive `CLIENTE`, que tem acesso à área de Documentos. Seleção de
unidade, importação de snapshot e estado interno de notificações permanecem operações locais do
aplicativo, sem criar registro de negócio do cliente.

Esta linha de base registra os controles preparados no código e os requisitos ainda pendentes
para implantação. **Ela não é uma auditoria de segurança nem confirma que o ambiente publicado
está seguro.** A tela do aplicativo e a validação no cliente não substituem controles no servidor.

## Requisitos antes de receber dados reais

1. **Segredos e variáveis de ambiente expostos.** Manter segredos de servidor em um gerenciador
   de segredos ou no cofre do ambiente de execução; nunca em HTML, JavaScript entregue ao
   navegador, aplicativo móvel, imagem Docker, log ou repositório. Rotacionar imediatamente
   qualquer segredo que tenha sido publicado. Valores públicos de configuração devem ser
   tratados como públicos.

2. **Validação no frontend.** Validar formato, campos obrigatórios e limites para dar retorno
   acessível e rápido. Tratar toda entrada do cliente como não confiável, mesmo quando a tela já
   validou.

3. **Validação no backend.** Revalidar cada campo e cada transição no servidor: esquema, tipo,
   tamanho, faixa e enumeração permitida. Aplicar autorização antes de ler ou alterar dados.
   Rejeitar por padrão campos e operações inesperados.

4. **SQL injection.** Usar consultas parametrizadas e parâmetros vinculados. Nomes de coluna,
   ordenação e identificadores dinâmicos devem vir de listas permitidas. Separar credenciais do
   banco por serviço e conceder o menor privilégio necessário.

5. **Autenticação fraca.** Exigir TLS em todo o fluxo; usar uma biblioteca ou provedor de
   identidade mantido; verificar a conta e oferecer recuperação com token de uso único e
   expiração. Evitar mensagens que confirmem se um e-mail existe. Exigir autenticação reforçada
   para funções administrativas e nova confirmação para ações críticas.

6. **IDOR e isolamento entre clientes.** Autorizar cada leitura, alteração, exclusão, exportação
   e download no nível do objeto e da organização em cada requisição. Derivar a organização da
   sessão autenticada, nunca de um identificador enviado pelo cliente. IDs imprevisíveis ajudam,
   mas não substituem autorização. Se o banco escolhido for PostgreSQL, projetar isolamento por
   organização desde as primeiras tabelas e validar políticas RLS junto com as regras da
   aplicação.

7. **Senhas em texto puro no banco.** Nunca guardar senha reversível ou em texto puro. Usar hash
   adaptativo próprio para senhas, preferencialmente Argon2id com salt único, através de
   biblioteca confiável. Guardar qualquer pepper fora do banco. Tokens de redefinição devem ser
   aleatórios, armazenados de forma protegida, de uso único e com validade curta.

8. **Força bruta e credential stuffing.** Combinar limitação por conta e origem, atraso
   progressivo, detecção de padrões distribuídos e respostas que não revelem a existência da
   conta. Bloqueios devem ser temporários e recuperáveis; não depender apenas de bloquear IPs.

9. **Envio duplicado ou repetido.** Desabilitar a ação enquanto a interface aguarda resposta e
   apresentar o estado de envio. No servidor, tornar operações mutáveis idempotentes quando uma
   repetição possa criar efeitos duplicados; a proteção da interface não é autoridade. A
   demonstração web permite alterar dados fictícios apenas no armazenamento do navegador e não
   envia operações ao servidor. Antes de ativar login ou escrita no app, confirmar o estado de
   carregamento e repetição em cada ação.

10. **CSRF.** Se a sessão web usar cookies, proteger requisições que alteram estado com token
   anti-CSRF e validação de origem; configurar SameSite de acordo com os fluxos necessários. Não
   usar GET para alterar dados. CORS não substitui proteção contra CSRF.

11. **Upload sem validação.** PDFs do acervo passam por validação de formato e tamanho na API.
   Uploads diretos ficam privados em quarentena até aprovação pela role dedicada
   `saniflow_document_validator`, que só executa a função de aprovação, sem acesso às tabelas.
   Downloads exigem aprovação e vínculo ao documento autorizado. O banco limita a organização
   a 100 objetos e 1 GiB. Evidências JPEG usam bucket e worker separados, até 5 MiB
   por imagem, 1.000 reservas/objetos e 1 GiB por organização. A aprovação fixa
   SHA, tamanho e caminho; retries não aprovam bytes de um caminho antigo. A
   leitura exige visita acessível e vínculo em resposta/NC, com acesso pré-vínculo
   só para o ator após aprovação. Validar no Storage real e definir limpeza da quarentena.

12. **XSS e respostas que revelam informação.** Codificar saída conforme o contexto e evitar
   HTML não confiável; adotar CSP e cabeçalhos de segurança. Respostas públicas devem ser
   genéricas, sem stack trace, consulta, caminho interno, segredo ou dado pessoal. Logs
   protegidos devem redigir credenciais, tokens e campos sensíveis.

13. **Dependências vulneráveis.** Manter lockfiles, inventário/SBOM e análise automatizada de
   dependências desde o início do backend. Corrigir vulnerabilidades conforme severidade e
   exposição, revisar dependências transitivas e validar compatibilidade antes de atualizar
   produção.

14. **Tokens mal dimensionados ou guardados.** Nunca colocar token em URL nem em
   localStorage/sessionStorage. Em web, preferir sessão/BFF com cookie HttpOnly, Secure e
   SameSite; em Android/iOS, usar Keystore/Keychain. Limitar escopo e duração do access token,
   rotacionar refresh tokens e permitir revogação no logout, troca de senha e incidente.

15. **Rate limit geral.** Aplicar cotas por rota e custo, com limites adequados por conta,
   organização e origem. Retornar 429 e Retry-After quando aplicável. Configurar corretamente
   proxies confiáveis para que limites por IP não usem um cabeçalho falsificável.

16. **Dados sensíveis expostos.** Minimizar coleta e retenção; usar TLS; restringir exports,
   observabilidade e suporte; mascarar dados em logs e ferramentas de análise; não incluir
   senha, token, segredo ou conteúdo de cliente em URLs, erros ou telemetria.

17. **SSRF.** Só aceitar URLs fornecidas pelo usuário quando a função realmente precisar buscar
   um endereço externo. Preferir lista de destinos permitidos, restringir protocolos, bloquear
   loopback, redes privadas, link-local e endpoints de metadados, revalidar DNS e
   redirecionamentos e impor limite de tempo, tamanho e saída de rede.

18. **Cookies inseguros.** Para cookies de sessão, exigir Secure e HttpOnly; escolher SameSite
   de acordo com o fluxo, limitar domínio e caminho, renovar o identificador ao autenticar ou
   elevar privilégios, definir expiração e invalidar no logout.

19. **CORS permissivo.** Permitir somente origens, métodos e cabeçalhos necessários por
   ambiente. Não combinar origem curinga com credenciais. CORS controla leitura pelo navegador;
   nunca substitui autenticação, autorização ou CSRF.

## Estado dos controles no cliente

O Android valida sessão real, token não vazio e não expirado, identidade igual à sessão e autoria
dos registros. O worker envia alterações e trilha com a mesma credencial capturada no início,
aceita do servidor somente IDs presentes no lote enviado e tenta sincronizar a trilha mesmo sem
alterações pendentes. A consulta local da trilha aplica o filtro de autoria antes do limite. O
iOS recusa POST sem token, filtra a fila pela autoria e verifica expiração e
correspondência entre credencial e sessão; renova a credencial antes do envio quando necessário.
A tarefa de fundo está conectada e exige verificação em aparelho. A tela
iOS só conclui a entrada se o Keychain aceitar a credencial.

Esses bloqueios são locais e não comprovam o comportamento do servidor. O código da API aplica
validação de entrada, limites por rota, CORS/origem explícitos, CSRF para ações web e RPCs sob JWT
do usuário. A migração deriva o tenant das associações autenticadas e reserva escritas no banco às
RPCs. `/ready` verifica Auth e as estruturas esperadas do banco, retornando apenas disponibilidade.
As políticas e RPCs passaram no PostgreSQL isolado; nenhum desses controles foi exercitado
em projeto Supabase ou implantação real. Autorização,
limites, cookies, TLS, logs e persistência precisam ser verificados no ambiente antes do uso.

A landing permanece `noindex` enquanto o domínio oficial e as URLs de produção não forem definidos.
O sitemap com endereço privado foi removido. A importação de fontes externas do Google Fonts deve
ser considerada na definição da política de privacidade e da política de cabeçalhos do host.

## Gate para produção

Antes de habilitar contas reais, revisar a arquitetura e os fluxos de dados; verificar
autenticação, recuperação, isolamento entre organizações, autorização por objeto,
expiração/revogação de sessão, repetição de operações, limites e logs; verificar uploads ou
buscas externas caso sejam adicionados; revisar dependências e configuração TLS/CORS/cookies no
ambiente implantado. Até esse gate ser cumprido, manter a demonstração claramente identificada e
sem entrada de credenciais reais.

## Referências

- [OWASP Application Security Verification
  Standard](https://owasp.org/www-project-application-security-verification-standard/)
- [OWASP Authentication Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [OWASP Password Storage Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Session Management Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP SQL Injection Prevention Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
- [OWASP Insecure Direct Object Reference Prevention Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html)
- [OWASP CSRF Prevention Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [OWASP REST Security Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)
- [OWASP File Upload Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- [OWASP SSRF Prevention Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
- [OWASP Cross Site Scripting Prevention Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
- [OWASP Secrets Management Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- [OWASP Vulnerable Dependency Management Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Vulnerable_Dependency_Management_Cheat_Sheet.html)
- [OWASP Credential Stuffing Prevention Cheat
  Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Credential_Stuffing_Prevention_Cheat_Sheet.html)
