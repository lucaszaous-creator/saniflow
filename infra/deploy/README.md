# Pacote de implantação

Preparação para uma única API atrás do Caddy com TLS, portal e site estáticos.
Este pacote ainda precisa de execução em Docker e homologação na VPS. Não houve publicação.

1. Concluir o gate documentado em `docs/auditoria-producao-2026-10-03/rodada-2`.
2. Configurar DNS dos três domínios, regras de entrada 80/443 e a rede privada.
3. Guardar configuração em `/etc/saniflow/api.env` fora do checkout, com leitura restrita. A API usa JWT do usuário; workers de cobrança/documentos usam roles dedicadas.
4. Configurar o compose com um arquivo externo baseado em `.env.example`.
5. Validar `docker compose --env-file /etc/saniflow/deploy.env -f infra/deploy/compose.yaml config --quiet` e `docker compose ... build`. Nunca publicar a saída de `config`, que pode incluir segredos.
6. Somente após aprovação do gate, iniciar com `docker compose ... up -d`. Verificar TLS, `/health`, `/ready`, cookies, origem/CSRF, dois tenants e webhooks do sandbox.

`172.31.50.10` é o único proxy confiável da API; a porta 8080 não está publicada.
Se a rede conflitar com a VPS, alterar a subnet e o IP em ambos os serviços.
Não confiar em toda a rede privada. Réplicas adicionais exigem limite compartilhado.

Os domínios precisam coincidir com `WEB_ORIGINS`, `PASSWORD_RECOVERY_URL`,
`STRIPE_PORTAL_RETURN_URL`, a configuração Auth e `site/portal/portal-api.js`.
O pacote mantém os domínios já usados pelo código; não comprova sua titularidade ou DNS.
A política CSP permite estilos locais e fontes do Google; scripts são locais.

## Operação exigida

- Provar restauração do banco, Storage e segredos em ambiente isolado; definir RPO/RTO.
- Monitorar disponibilidade, erros, latência, filas de sync, falhas de webhook e cota de arquivos; alertas com responsável.
- Configurar SMTP real e comprovar recuperação/convite com tokens de uso único.
- Manter imagem anterior para rollback da API. Migrations exigem compatibilidade e plano específico de reversão, sem apagar dados.
- Definir retenção de documentos/auditoria, termos, privacidade e procedimento de suporte/incidentes.
- Fixar os digests das imagens aprovadas antes da implantação. As tags deste template ainda precisam ser resolvidas e validadas.
- Validar backups dos volumes Caddy e do acervo; dados Storage não estão nos volumes deste compose.

Limites de memória/CPU são uma configuração inicial do template. O teste localhost
nunca substitui a medição nessa configuração e nessa VPS.
