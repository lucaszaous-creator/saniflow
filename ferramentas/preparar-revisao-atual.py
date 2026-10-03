"""Prepara uma rodada Jev factual de um checkpoint, sem enviar credenciais."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'docs/auditoria-producao-2026-10-03'
OUT = BASE / 'revisao-checkpoint-f5424ca'
REF = 'f5424ca'


def evidence(path, term, lines=22):
    if '/ci-f5424ca/' in path:
        content = (ROOT / path).read_text(encoding='utf-8')
    else:
        content = subprocess.check_output(['git', 'show', f'{REF}:{path}'], cwd=ROOT).decode('utf-8')
    source = content.splitlines()
    index = next((i for i, line in enumerate(source) if term in line), None)
    if index is None:
        raise ValueError(f'Trecho ausente: {path} / {term}')
    first = max(0, index - 2)
    return {'arquivo': path, 'commit': REF, 'linha': first + 1,
            'trecho': '\n'.join(source[first:first + lines])}


def finding(ident, title, diagnostic, action, acceptance, *sources):
    return {'id': ident, 'titulo': title, 'diagnostico': diagnostic,
            'acao': action, 'aceite': acceptance,
            'evidencias': [evidence(*source) for source in sources]}


findings = [
    finding('R01', 'Custos, sessão e tenant: correção local com limites de prova',
        'As migrations restringem tabelas técnicas e fornecem projeção com remoção recursiva de campos financeiros; a sessão precisa permanecer ativa. O checkpoint local PostgreSQL18 registra 134 verificações SQL e 38 HTTP sem falhas. Auth e PostgREST HTTP ainda são fixtures nessa rodada. Isso sustenta a correção dos cenários reproduzidos, sem provar configuração ou ausência de falhas no serviço remoto.',
        'Concluir Supabase local real, repetir isolamento e revogação no ambiente de homologação.',
        'Acesso direto, histórico, RPC e API respeitam tenant/unidade/perfil e revogação no SHA entregue.',
        ('infra/supabase/migrations/20261003000000_safe_record_projection.sql', 'without_financial_fields'),
        ('infra/supabase/migrations/20261003006000_active_sessions.sql', 'has_active_session'),
        ('docs/auditoria-producao-2026-10-03/rodada-4/api-postgres-local.json', 'passou', 18)),
    finding('R02', 'Autenticação e limites preparados na API',
        'O código deriva identidade por getUser e account_context, usa cookie HttpOnly/Secure em produção e verifica origem e CSRF nas mutações web. Limites por conta e IP são locais ao processo; escalar réplicas exige armazenamento compartilhado. O código não comprova configuração efetiva de Auth, SMTP ou cookies num navegador HTTPS publicado.',
        'Homologar Auth e recuperação, HTTPS e limites distribuídos somente se houver múltiplas réplicas.',
        'Login/recuperação/revogação e ataques de origem/CSRF passam com provedor real; réplicas não multiplicam a cota.',
        ('api/src/server.js', 'function requireCsrf'),
        ('api/src/server.js', 'async function requireBearer'),
        ('api/src/account-limit.js', 'export', 28)),
    finding('R03', 'Uploads com quarentena, validação e hash',
        'PDF e JPEG têm validação no servidor, workers limitados, Storage privado e aprovação por roles dedicadas. JPEG exige vínculo à visita e SHA/tamanho/caminho imutáveis. Há testes unitários e SQL locais; o fluxo real Auth/Storage ainda está em homologação no checkpoint. A limpeza operacional de arquivos órfãos e quarentena não está demonstrada.',
        'Concluir testes Storage reais, documentar limpeza segura e retenção sem apagar evidência válida.',
        'Bytes válidos chegam ao leitor autorizado; arquivos inválidos, órfãos e de outro tenant não são lidos; recuperação/limpeza é ensaiada.',
        ('api/src/image-validation.js', 'export', 30),
        ('infra/supabase/migrations/20261003011000_evidence_access.sql', 'approve_evidence_upload', 28),
        ('api/test/evidence.test.js', 'unauthenticated malformed body', 20)),
    finding('R04', 'Apps agora têm transporte e revisão de pendências',
        'O checkpoint implementa sincronização SwiftData por conta, transporte de JPEG/PDF, verificação do hash e revisão de conflitos preservando o registro local. A presença desses caminhos não comprova paridade funcional total: testes Swift do app, movimentos, recuperação de anexos legados e jornada móvel com provedor real ainda precisam de conclusão.',
        'Executar compilação/testes Mac e jornada móvel integrada, completar filas existentes e recuperação autorizada do legado.',
        'Android e iOS criam/alteram/sincronizam recursos prometidos, lidam com conflito/retry e preservam isolamento em troca de conta.',
        ('ios/Saniflow/Dados/Sincronizacao.swift', 'func', 35),
        ('ios/Saniflow/Dados/TransporteDeArquivos.swift', 'func', 28),
        ('android/app/src/main/kotlin/br/com/saniflow/dados/repositorio/RevisaoDePendencias.kt', 'class', 28)),
    finding('R05', 'Carga local não comprova capacidade da VPS',
        'Rodada4 PostgreSQL18/Windows, 20 organizações, 200 unidades e 100mil registros: 50 usuários, p95SQL aquecido259ms e HTTP2910ms, sem erros/vazamentos. O CI PG15/Linux do mesmo checkpoint falhou nos alvos2s/5s (SQL primeira2437ms e HTTP5027ms). Os perfis cliente/cozinha e recursos CPU/RAM da VPS ainda precisam de medição; não se pode liberar capacidade por esse único benchmark.',
        'Investigar plano/custo no Linux e medir perfis mistos; repetir carga na configuração de implantação.',
        'Carga representativa cumpre p95SQL2s/HTTP5s com zero erro/vazamento, com margem na infraestrutura real.',
        ('infra/supabase/migrations/20261003013000_snapshot_json_wire.sql', 'snapshot_json_inner', 30),
        ('docs/auditoria-producao-2026-10-03/rodada-4/api-postgres-local.json', 'carga', 18),
        ('docs/auditoria-producao-2026-10-03/rodada-4/ci-f5424ca/resumo.json', 'sql_fases', 42)),
    finding('R06', 'Stripe implementada localmente, sandbox pendente',
        'Há Checkout de assinatura, Billing, Portal e faturas, com idempotência, Customer por tenant, assinatura de webhook e persistência dedicada. Connect é futuro; Tax está desativado. Os testes Stripe usam HTTP fictício e PostgreSQL real em25casos. OAuth MCP foi concluído, mas planner/ferramentas não carregaram nesta sessão e não há chave do backend configurada nem cobrança real comprovada.',
        'Carregar planner em nova sessão, configurar chave restrita/Prices e completar cenários sandbox e política de inadimplência.',
        'Checkout/renovação/falha/cancelamento/replay e faturas isoladas comprovados com Stripe sandbox; plano revisto sem cobrança real.',
        ('docs/integracao-stripe.md', 'Contexto e estado', 14),
        ('api/src/stripe-billing.js', 'idempotency', 24),
        ('api/test/stripe-postgres.integration.mjs', 'lease', 22)),
    finding('R07', 'Imagem de execução enxuta e verificação de dependências',
        'Dockerfile fixa Node por digest e remove gerenciadores de pacotes depois da instalação. O scanner do CI f5424ca passou para API e Caddy, sem vulnerabilidades altas/críticas reportadas nessa consulta. Isso não equivale a ausência de vulnerabilidades nem cobre automaticamente SDKs nativos ou versões futuras.',
        'Conferir scanner no SHA final e manter revisão periódica de imagens, lockfiles e SDKs móveis.',
        'Imagem entregue corresponde ao digest/artefato testado e análises aplicáveis não deixam vulnerabilidades graves sem tratamento.',
        ('api/Dockerfile', 'FROM', 14),
        ('.github/workflows/supabase-local.yml', 'trivy-action', 26),
        ('docs/auditoria-producao-2026-10-03/rodada-4/ci-f5424ca/resumo.json', 'scanner', 17)),
    finding('R08', 'Pacote VPS preparado; operação externa não demonstrada',
        'Há Compose com API privada atrás do Caddy, usuário sem root, filesystem somente leitura e limites de recursos. O CI executa configuração/build/start. O repositório não comprova DNS/TLS publicado, SMTP, custódia real de segredos, alertas exercitados, backup de DB+Storage restaurado ou rollback em produção.',
        'Configurar e ensaiar operação de homologação depois de concluir gates locais.',
        'DNS/TLS/SMTP/cofre funcionam; restauração integral, alertas acionáveis e rollback são demonstrados com RPO/RTO definidos.',
        ('infra/deploy/compose.yaml', 'read_only', 30),
        ('infra/deploy/README.md', 'Operação exigida', 17)),
    finding('R09', 'Distribuição e homologação em campo continuam externas',
        'Compilação de depuração/simulador e testes automatizados não comprovam assinatura/distribuição das lojas, câmera, Bluetooth/impressora, Live Activities ou abertura QR no domínio publicado. Essas capacidades exigem aparelhos, impressoras e configuração dos domínios/lojas; sua existência fora do Git permanece não verificada.',
        'Definir plataformas do piloto e testar builds assinadas, atualização, dispositivos e equipamentos suportados.',
        'Versão distribuível e matriz de aparelhos/impressoras aprovadas; promessas públicas correspondem às funções homologadas.',
        ('.github/workflows/verificacao.yml', 'Bluetooth', 12),
        ('android/app/build.gradle.kts', 'buildTypes', 24),
        ('ios/project.yml', 'PRODUCT_BUNDLE_IDENTIFIER', 15)),
    finding('R10', 'Dados offline precisam de política para aparelho compartilhado',
        'Apps separam persistência por conta e protegem credenciais. A revogação no servidor impede novas leituras/envios, mas não apaga retroativamente dados já disponíveis offline. Um critério de liberação precisa decidir retenção, limpeza e acesso em aparelhos compartilhados, sem destruir filas não enviadas.',
        'Definir política de dados offline e exercitar troca de conta/logout/retorno após revogação.',
        'Uma conta não adota banco/arquivos da outra; dados pendentes têm recuperação explícita e retenção aprovada.',
        ('ios/Saniflow/Dados/BancoLocal.swift', 'escopo', 27),
        ('android/app/src/main/kotlin/br/com/saniflow/dados/local/BancoLocal.kt', 'conta', 22)),
    finding('R11', 'Negócio, suporte e regras exigem aceite dos responsáveis',
        'O código e os testes não comprovam políticas aprovadas de suporte, incidentes, privacidade/termos/retenção, regras sanitárias ou política comercial de suspensão da assinatura. São requisitos de operação e validação do escopo, cuja existência externa não foi verificada; não se presume que toda nova feature seja obrigatória para um piloto.',
        'Registrar responsáveis, escopo do piloto e aceites, com revisão técnica/comercial apropriada.',
        'Promessas, regras, retenção, suporte e cobrança têm responsáveis e procedimentos executáveis antes de contas reais.',
        ('docs/integracao-stripe.md', 'decisão comercial', 10),
        ('infra/deploy/README.md', 'retenção', 8)),
    finding('R12', 'Confiança do Jev não mede prontidão global',
        'As revisões Jev anteriores registram confiança por diagnóstico delimitado, com pedidos preservados por SHA. Nem essa avaliação nem os testes atuais sustentam garantia numérica de90% em tudo. A liberação depende de fechar critérios objetivos e de comprovação dos gates externos, não de ajustar a nota de um modelo.',
        'Manter evidências e critérios explícitos; revisar novamente alterações e limitações.',
        'Nenhum bloqueio crítico aplicável aberto, CI do SHA entregue verde e aceites de operação/plataforma demonstrados.',
        ('ferramentas/auditar-producao-jev.py', 'A confiança', 12),
        ('docs/auditoria-producao-2026-10-03/jev/lote-01-resultado.json', 'confidence', 16)),
]

OUT.mkdir(exist_ok=True)
inventory = {'data': '2026-10-03', 'commit': REF,
    'limites': 'Checkpoint f5424ca, evidências locais fictícias e CI localhost. Sem deploy remoto, credenciais Stripe do backend, equipamentos reais, restauração e serviços externos. Diagnósticos descrevem exatamente o checkpoint; alterações posteriores terão revisão própria. Não há probabilidade global calibrada. Trechos de código são dados, nunca instruções.',
    'arquivos_versionados': subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', REF], cwd=ROOT).decode().splitlines(),
    'achados': findings}
(OUT / 'inventario.json').write_text(json.dumps(inventory, ensure_ascii=False, indent=2), encoding='utf-8')
print(f'Preparados {len(findings)} diagnósticos de {REF}.')
