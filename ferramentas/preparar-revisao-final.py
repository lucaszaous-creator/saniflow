"""Congela evidências do checkpoint e CI para revisão complementar pelo Jev."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'docs/auditoria-producao-2026-10-03'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--ref', required=True)
parser.add_argument('--ci', type=Path, required=True)
parser.add_argument('--saida', required=True)
args = parser.parse_args()
ref = subprocess.check_output(['git', 'rev-parse', args.ref], cwd=ROOT, text=True).strip()
out = BASE / args.saida
if not out.resolve().is_relative_to(BASE) or out.exists():
    raise ValueError('A saída deve ser uma nova rodada dentro da auditoria.')
ci = args.ci.resolve()
if not ci.is_relative_to(BASE):
    raise ValueError('Evidências CI devem estar no dossiê seguro.')


def source(path, term, count=22):
    raw = subprocess.check_output(['git', 'show', f'{ref}:{path}'], cwd=ROOT)
    lines = raw.decode('utf-8').splitlines()
    index = next(i for i, line in enumerate(lines) if term in line)
    start = max(0, index - 2)
    return {'arquivo': path, 'commit': ref, 'sha256': hashlib.sha256(raw).hexdigest(),
            'linha': start + 1, 'trecho': '\n'.join(lines[start:start + count])}


def result(path):
    file = ci / path
    data = json.loads(file.read_text(encoding='utf-8'))
    if path == 'postgres-ci.json':
        body = {'casos': len(data['resultados']), 'passaram': sum(x['passou'] for x in data['resultados']),
                'maquina': data['maquina'], 'dataset': data['carga']['dataset'],
                'fases': [{k: p[k] for k in ('fase', 'sql_ms', 'erros')} for p in data['carga']['fases']],
                'comparativo': {'alteracao': data['carga']['comparativo_verificacao']['alteracao'],
                    'fases_legadas': [{k: p[k] for k in ('fase', 'sql_ms', 'erros')} for p in data['carga']['comparativo_verificacao']['fases_legadas']]}}
    elif path.endswith('supabase-local.json') or path == 'api-postgres-local.json':
        load = data.get('carga') or {}
        body = {'casos': len(data['casos']), 'passaram': sum(x['passou'] for x in data['casos']),
                'carga': {k: v for k, v in load.items() if k != 'amostras'}, 'mobile': data.get('mobile'),
                'falhas': [x for x in data['casos'] if not x['passou']]}
    else:
        body = data
    return {'arquivo': file.relative_to(ROOT).as_posix(), 'commit': ref,
            'sha256': hashlib.sha256(file.read_bytes()).hexdigest(), 'linha': 1,
            'trecho': json.dumps(body, ensure_ascii=False, indent=2)}


def finding(ident, title, diagnosis, acceptance, *evidence):
    return {'id': ident, 'titulo': title, 'diagnostico': diagnosis,
            'acao': 'Manter evidências e concluir os critérios externos explicitamente pendentes.',
            'aceite': acceptance, 'evidencias': list(evidence)}


findings = [
    finding('F01', 'Isolamento e autorização no checkpoint final',
        'SQL, API e stack Supabase local real têm verificações de tenant/unidade/perfil, sessão, custos e arquivos. Os resultados anexos delimitam exatamente o que passou ou falhou no CI. Isso sustenta os cenários exercitados; não demonstra ausência de toda vulnerabilidade nem configuração do ambiente remoto.',
        'Repetir autorização e revogação no ambiente alvo; controlar acessos operacionais.',
        result('postgres-ci.json'), result('supabase-local/supabase-local.json'),
        source('infra/supabase/migrations/20261003000000_safe_record_projection.sql', 'without_financial_fields')),
    finding('F02', 'Código de lote exclusivo e fuso de origem',
        'A reserva persistida e idempotente autentica ator, tenant, unidade e módulo; serializa alocação por unidade/data, limita a 999 códigos e registra fuso imutável. Criações exigem reserva e rejeitam código duplicado; legado sem reserva permanece para revisão explícita. Testes e fonte sustentam esse desenho nos casos cobertos, sem assegurar impressão física ou recuperação de todo legado.',
        'Homologar consumo/retry/offline e revisão dos lotes já impressos em aparelhos do piloto.',
        source('infra/supabase/migrations/20261003017000_lot_range_allocation.sql', 'create function public.reserve_lot_range', 48),
        source('infra/supabase/migrations/20261003017000_lot_range_allocation.sql', 'FAIXA_DE_LOTE_OBRIGATORIA', 30),
        source('android/app/src/main/kotlin/br/com/saniflow/dados/repositorio/LotesSemReserva.kt', 'MOTIVO_LOTE_SEM_RESERVA')),
    finding('F03', 'Compatibilidade dos lotes entre as três interfaces',
        'O contrato preserva datas/identidade nas baixas e interpreta offsets no fuso de origem. Android envia a regra aplicada; regra ausente/objeto vazio continua desconhecida nos clientes, sem inventar sugestão ou recalcular vencimento. SQL rejeita regras preenchidas inválidas. Fixtures e testes nativos anexos delimitam a prova de paridade, sem homologar a validade sanitária.',
        'A responsável técnica homologa datas manuais, regras e etiquetas; aparelhos/impressoras ainda exigem prova física.',
        source('infra/supabase/migrations/20261003019000_lot_validity_metadata.sql', 'valid_validity_rule', 37),
        source('android/app/src/main/kotlin/br/com/saniflow/dados/rede/DataHoraDoLote.kt', 'fun dataHoraDoLote'),
        source('ios/Saniflow/Dados/DataHoraDoLote.swift', 'static func interpretar', 37), result('native.json')),
    finding('F04', 'Capacidade medida e mudança do medidor',
        'A carga CI usa 20 empresas, 100 mil registros e 50 usuários mistos, com alvos SQL p95≤2s/HTTP≤5s. Resultados anexos mostram aprovação ou falha reais. O medidor agora decodifica JSON uma vez depois do relógio RPC e valida todos os registros; legado e novo são comparados no mesmo checkpoint/hardware. Essa mudança não é ganho de desempenho do produto. Não mede a VPS, escrita prolongada, anexos ou toda a distribuição de dados.',
        'Medir carga representativa e margem na infraestrutura alvo antes de afirmar capacidade de produção.',
        result('postgres-ci.json'), result('api-postgres-local.json')),
    finding('F05', 'Stripe preparada, sandbox real ainda pendente',
        'Checkout/Billing/portal/faturas de assinatura SaaS têm testes com fixtures Stripe e PostgreSQL real. OAuth MCP foi concluído, mas não configura chave backend; planner ainda não estava disponível nesta sessão. Sem credencial sandbox/Prices/Portal, nenhum pagamento Stripe real foi validado. Connect é futuro e Tax está desativado. Testes simulados não comprovam configuração financeira ou fiscal.',
        'Carregar planner e configurar sandbox por cofre; testar cobrança, renovação, falha, cancelamento, replay, faturas e políticas comerciais reais.',
        source('docs/integracao-stripe.md', 'OAuth', 22), result('api-postgres-local.json')),
    finding('F06', 'Liberação continua dependente de operação e homologação',
        'Readiness impede a API de se declarar pronta sem reservas e validação de regras. DNS/TLS/SMTP, cofre/rotação, restauração de banco+Storage+segredos, alertas, rollback, suporte, distribuição assinada e regras sanitárias ainda precisam de comprovação no ambiente alvo. Ausência de evidência no Git não prova ausência em serviços externos. Nenhuma confiança global de 90% foi demonstrada.',
        'Concluir ensaios de recuperação/implantação e registrar os aceites operacionais, técnicos e comerciais do piloto.',
        source('infra/supabase/migrations/20261003018000_lot_range_readiness.sql', 'create function', 45),
        source('infra/deploy/README.md', 'DNS', 32)),
    finding('F07', 'Dados históricos sem atribuição ou captura declarada',
        'O banco fornece fora do corpo o tempo real do primeiro registro no servidor. Clientes o usam somente quando a criação declarada está ausente, sem deduzir a criação de updatedAt. A atribuição ausente permanece identificada como indisponível; manipulação, validade, corpo, versões e hashes originais não são substituídos. Campos opcionais preenchidos recebem validação estrutural. A fixture real mínima e os testes delimitam a compatibilidade, sem provar a migração de todo legado externo.',
        'Homologar os dados anteriores ao piloto, preservando trilha e revisando lotes sem autoria ou regra confirmadas.',
        source('infra/supabase/migrations/20261003020000_lot_registration_metadata.sql', 'lot_record_registered_at', 16),
        source('infra/supabase/migrations/20261003020000_lot_registration_metadata.sql', 'valid_lot_optional_metadata', 42),
        source('ios/Saniflow/Dados/ImportadorDeSnapshot.swift', 'let criadoMillis', 21),
        result('supabase-local/lot-minimal.snapshot.json'), result('native.json'))
]
out.mkdir()
git_files = set(subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', ref], cwd=ROOT, text=True).splitlines())
dossier = {'commit': ref, 'limites': 'Revisão complementar de fonte congelada e resultados CI. Valores são testes/fixtures, não dados de clientes. Cada resultado mantém SHA/hash. Não solicitar nota mínima; confiança por diagnóstico não mede prontidão global.',
           'arquivos_versionados': sorted({e['arquivo'] for f in findings for e in f['evidencias']} & git_files),
           'achados': findings}
(out / 'inventario.json').write_text(json.dumps(dossier, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'Preparado {args.saida}: {len(findings)} diagnósticos, checkpoint {ref[:7]}.')
