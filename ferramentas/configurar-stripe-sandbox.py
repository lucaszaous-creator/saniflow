"""Configura somente o catálogo de homologação no sandbox explicitamente selecionado.

Usa a sessão oficial da CLI, sem extrair ou publicar sua credencial. O backend
continua exigindo uma chave restrita própria. Nenhum Customer ou pagamento é criado.
"""
import argparse
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--conta-sandbox', required=True)
parser.add_argument('--saida', type=Path, required=True)
args = parser.parse_args()
if args.conta_sandbox != 'acct_1UMSkLIzACTVaOFb':
    raise ValueError('Este roteiro foi aprovado somente para o sandbox Saniflow identificado no Dashboard.')
cli = shutil.which('stripe')
if not cli:
    raise ValueError('Instale a Stripe CLI oficial e autorize o sandbox.')
# Shims npm no Windows são executados com Node, sem montar comandos cmd/PowerShell.
shim = Path(cli).parent / 'node_modules/@stripe/cli/bin/shim.js'
command = [shutil.which('node'), str(shim)] if shim.is_file() else [cli]
if not command[0]:
    raise ValueError('Node indisponível para o shim da CLI.')

def invoke(arguments, missing=False):
    result = subprocess.run([*command, *arguments], cwd=ROOT, capture_output=True,
                            encoding='utf-8', timeout=40)
    try:
        data = json.loads(result.stdout)
    except json.JSONDecodeError:
        raise ValueError('Stripe CLI não retornou JSON confirmado; saída bruta não publicada.') from None
    if result.returncode or data.get('error'):
        if missing and data.get('error', {}).get('code') == 'resource_missing':
            return None
        raise ValueError('Operação Stripe não confirmada: ' + str(data.get('error', {}).get('code', result.returncode)))
    return data

def check_account():
    current = invoke(['whoami', '--format', 'json'])
    if current.get('account_id') != args.conta_sandbox or current.get('mode') != 'test':
        raise ValueError('CLI deve estar no sandbox identificado, em mode=test. Nenhuma escrita permitida.')

def request(*arguments, missing=False):
    check_account()
    return invoke([*arguments, '--stripe-version', '2026-09-30.endive'], missing=missing)

product_id = 'prod_SaniflowHomologacao20261003'
product = request('products', 'retrieve', product_id, missing=True)
if product is None:
    product = request('products', 'create', '--id', product_id,
        '--name', 'Saniflow Homologação',
        '--description', 'Assinatura de homologação: R$ 10 por mês, sem período de teste. Ambiente sandbox.',
        '-d', 'metadata[saniflow_environment]=sandbox',
        '-d', 'metadata[saniflow_plan]=homologacao',
        '--idempotency', 'saniflow-sandbox-product-homologacao-v1', '--confirm')
if (product.get('livemode') is not False or product.get('active') is not True
        or product.get('metadata', {}).get('saniflow_environment') != 'sandbox'):
    raise ValueError('Product incompatível com o catálogo de homologação.')
lookup = 'saniflow_homologacao_brl_1000_month_v1'
prices = request('prices', 'list', '-d', f'lookup_keys[0]={lookup}', '--limit', '2')['data']
if len(prices) > 1:
    raise ValueError('Lookup de Price ambíguo.')
price = prices[0] if prices else request('prices', 'create', '--product', product['id'],
    '--currency', 'brl', '--unit-amount', '1000', '-d', 'recurring[interval]=month',
    '-d', f'lookup_key={lookup}', '-d', 'metadata[saniflow_environment]=sandbox',
    '--idempotency', 'saniflow-sandbox-price-homologacao-v1', '--confirm')
if (price.get('livemode') is not False or price.get('active') is not True
        or price.get('currency') != 'brl' or price.get('unit_amount') != 1000
        or price.get('product') != product['id'] or price.get('recurring', {}).get('interval') != 'month'
        or price.get('recurring', {}).get('interval_count') != 1):
    raise ValueError('Price diverge do plano autorizado.')
configs = request('billing_portal', 'configurations', 'list', '--limit', '100')
matches = [x for x in configs['data'] if x.get('metadata', {}).get('saniflow_setup') == 'localhost_homologacao_v1']
if configs.get('has_more') or len(matches) > 1:
    raise ValueError('Catálogo de configurações exige revisão; não criar duplicata.')
portal = matches[0] if matches else request('billing_portal', 'configurations', 'create',
    '--name', 'Saniflow localhost homologação', '--default-return-url', 'http://localhost:4173/portal/',
    '-d', 'features[invoice_history][enabled]=true',
    '-d', 'features[payment_method_update][enabled]=true',
    '-d', 'features[subscription_cancel][enabled]=true',
    '-d', 'features[subscription_cancel][mode]=at_period_end',
    '-d', 'features[subscription_update][enabled]=false',
    '-d', 'features[customer_update][enabled]=false',
    '-d', 'login_page[enabled]=false', '-d', 'metadata[saniflow_setup]=localhost_homologacao_v1',
    '--idempotency', 'saniflow-sandbox-portal-homologacao-v1', '--confirm')
if portal.get('livemode') is not False or portal.get('active') is not True:
    raise ValueError('Configuração Customer Portal incompatível.')
if (portal.get('default_return_url') != 'http://localhost:4173/portal/'
        or portal.get('login_page', {}).get('enabled') is not False):
    raise ValueError('Retorno ou login público do Customer Portal diverge da homologação.')
features = portal['features']
if (not features['invoice_history']['enabled'] or not features['payment_method_update']['enabled']
        or not features['subscription_cancel']['enabled'] or features['subscription_cancel']['mode'] != 'at_period_end'
        or features['subscription_update']['enabled'] or features['customer_update']['enabled']):
    raise ValueError('Features do portal divergem da homologação.')
summary = {'contaSandbox': args.conta_sandbox, 'livemode': False,
    'productId': product['id'], 'priceId': price['id'], 'portalConfigurationId': portal['id'],
    'plano': 'homologacao', 'moeda': 'brl', 'valorCentavos': 1000, 'intervalo': 'month',
    'trialDias': 0, 'automaticTax': False, 'connect': 'etapa futura',
    'portal': {'faturas': True, 'atualizaPagamento': True, 'cancelamento': 'fim do período', 'trocaPlano': False},
    'limites': 'Catálogo real de sandbox. Não comprova Checkout pago, webhooks, backend com chave restrita ou renovação. Nenhuma operação live.'}
args.saida.parent.mkdir(parents=True, exist_ok=True)
args.saida.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
print(json.dumps(summary, ensure_ascii=True))
