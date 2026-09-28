# Baixas e perdas sincronizadas

O histórico do portal deriva das baixas efetivamente registradas nos lotes.
Descartes por vencimento, avaria e temperatura contam como perdas; consumo,
transferência e devolução aparecem como outras baixas. Quantidade, medida,
observação, data e responsável acompanham cada registro, com exportação CSV.

Custos aparecem apenas para os perfis técnicos no portal. O total soma somente
valores registrados e mostra quantas perdas estão sem custo; não atribui zero
às perdas sem estimativa. A API móvel também omite o custo da baixa para perfis
sem acesso a custos.

A estimativa Android usa o custo total da ficha proporcional ao rendimento final:
peso com peso, volume com volume e contagem com contagem. Porções explicitamente
indicadas usam o número de porções da ficha. Não há conversão presumida entre
peso e volume nem entre embalagem e porção. Insumo ausente, rendimento inválido,
medida desconhecida ou resultado fora do intervalo numérico deixam o custo nulo.
O arredondamento em centavos ocorre uma vez, depois da proporção, sem multiplicar
um custo por porção previamente arredondado.

Na emissão de etiquetas, quantidade total do lote e número de cópias são campos
separados. A medida pode ser unidade, porção, grama, quilo, mililitro ou litro.
O layout impresso identifica a quantidade como **QTD. DO LOTE**. Essa indicação
não declara a quantidade individual de cada embalagem.

O Android envia a baixa como alteração específica, com motivo, quantidade,
observação, custo opcional, data e autoria. A correção do contrato evita que a
baixa fique apenas local por não ter seus campos serializados. Filas antigas já
serializadas antes dessa correção não são reescritas automaticamente.

Emissão e baixa são gravadas com seus movimentos, trilha e fila em transações
Room. A migração 8 mantém identificação, nome e registro profissional do autor
da baixa separados do autor da emissão. Registros antigos sem autoria própria
informam essa ausência, sem atribuir a baixa ao criador do lote. Erros de gravação
aparecem na tela de rastreio, e uma baixa salva agenda tentativa de sincronização.

A migração de segurança valida motivo, quantidade e data e impede a sobrescrita
dos campos de uma baixa já registrada. A autoria da primeira baixa é determinada
pela sessão autenticada. As mudanças precisam ser aplicadas no Supabase e
validadas com contas reais antes do uso operacional.

O APK compilou e a sintaxe JavaScript foi conferida. A integração Android–API–portal
e os controles SQL ainda não foram verificados em um servidor configurado.

## Registro de impressão no Android

A confirmação de uma nova etiqueta grava lote, movimento, auditoria, outbox,
cabeçalho da impressão e seus itens na mesma transação Room. Falhas antes do
commit desfazem a operação inteira; uma nova tentativa não deixa um lote órfão.
Outros caminhos de enfileiramento também gravam cabeçalho e itens atomicamente.
A confirmação bloqueia toques repetidos enquanto grava e, depois de concluir,
exige a ação explícita “Criar outro lote” para registrar outra produção.

Enfileirar não comprova impressão física. Se o processo encerrar depois do
commit, o trabalho já salvo deve ser retomado pela fila. Falhas de transporte
e confirmação física continuam dependendo da impressora e de validação em
aparelho real. O cálculo de validade cancela pedidos anteriores ao trocar
produto ou conservação, evitando confirmar um prazo de uma seleção anterior.
