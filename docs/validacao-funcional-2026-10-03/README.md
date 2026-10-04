# Validação funcional local — 3 de outubro de 2026

Este documento registra a captura inicial enviada ao Jev. Os resultados posteriores estão em [builds e testes finais](builds-e-testes-finais.md), incluindo 13 testes instrumentados Android, 110 testes da API e build/testes completos iOS.

Na captura inicial, o portal foi exercitado em navegador com a API localhost, o Android tinha APK debug e resultados unitários locais, e o código iOS possuía alterações e uma configuração de build para macOS. Não havia build iOS dessa revisão confirmado nessa captura. As evidências não equivalem a produto pronto para produção.

## Evidências desta rodada

| Frente | Resultado observado | Limite |
| --- | --- | --- |
| API | 108 testes aprovados, zero falhas | A suíte reúne contratos distintos; os testes localhost substituem serviços externos por fixtures |
| Portal | Dez cenários no Microsoft Edge headless, processo encerrado com código zero | Login, plano, cancelamento, medição, lote e layout selecionados; não cobre todos os módulos |
| Android | APK debug de 26.160.024 bytes; JUnit: 45 testes, 44 aprovados, um ignorado, zero erros/falhas | Não comprova release assinado ou execução em aparelho físico |
| iOS | Fontes atualizadas e job de build/test em macOS 15 no workflow | Windows sem `xcrun`, `xcodebuild` ou Swift no PATH; execução atual do build não confirmada |
| Jev | API real respondeu aos seis diagnósticos selecionados | Revisão por modelo das evidências enviadas; não substitui testes ou certificação |

O smoke de navegador confirmou seleção de plano pela landing, login por cookie, aceite explícito da simulação, ativação Essencial, troca para Profissional, cancelamento ao fim do período e sua reversão, persistência após recarregar, criação/leitura de medição de temperatura, criação de lote sem impressão e tela de 390 px sem overflow horizontal. Não foram observados erros JavaScript durante essa execução. O estado fictício ficou no plano Profissional em avaliação, com cancelamento desfeito e registros locais de teste.

Os testes do servidor verificaram a avaliação única de 14 dias, preservação do seu prazo ao trocar de plano e recusa de uma nova avaliação após o vencimento. O ambiente não fabrica uma assinatura paga, fatura ou renovação. O catálogo local contém Essencial R$ 99, Profissional R$ 249 e Rede R$ 599 mensais; esses valores permanecem propostas comerciais para validação nesta fase.

O arquivo JSON local inspecionado já usa a regra de produto `RESFRIADO`, com `quantidade`, `unidade`, `base` e `venceNoFimDoDia`, conforme o formato esperado pelo decoder Android. A forma anterior `REFRIGERADO: { horas: ... }` não estava no estado inspecionado. A compatibilidade estrutural não substitui a importação e execução nos aparelhos Android e iOS.

A impressão foi retirada da navegação ativa verificada, com Produção dedicada a lotes. Modelos e rotas históricas permanecem para compatibilidade. A presença desses arquivos não significa que a impressão esteja acessível ao usuário.

## Revisão independente com Jev

Foi executado `ferramentas/auditar-producao-jev.py --executar`, com o modelo solicitado `jev-1.13.0` e credencial externa ao repositório. Somente achados, limites, nomes de arquivos e trechos selecionados foram enviados. A credencial não foi copiada para o dossiê nem impressa.

| Achado | Diagnóstico específico | Classificação | Confiança retornada |
| --- | --- | --- | ---: |
| F01 | Fluxos selecionados do portal funcionam em localhost, com ressalvas sobre serviços simulados | Sustentado | 76% |
| F02 | Planos e ciclo de assinatura local não confundem simulação com pagamento | Sustentado | 76% |
| F03 | Impressão retirada da navegação ativa selecionada, preservando código histórico | Sustentado | 78% |
| F04 | APK debug e resultados unitários Android observados, sem alegar publicação ou aparelho físico | Sustentado | 75% |
| F05 | Build iOS atual não confirmado neste host; o workflow por si só não comprova execução | Sustentado | 75% |
| F06 | Proxy/validações locais exercitados, com auth/banco/armazenamento/cobrança externos simulados | Sustentado | 79% |

Esses números representam a confiança retornada para cada diagnóstico. Não são probabilidade de segurança, completude, ausência de bugs ou prontidão global. O endpoint não retornou justificativas textuais nesta resposta tipada.

## Arquivos e reprodução

- `inventario.json`: escopo, arquivos rastreados na captura, seis diagnósticos e trechos enviados.
- `jev/lote-01-pedido.json`: pedido real enviado ao Jev, sem credenciais.
- `jev/lote-01-resultado.json`: classificações e confiança, consumo informado e SHA-256 do pedido.
- `evidencias-locais.json`: contagens JUnit, hashes dos XMLs, hash/tamanho do APK e formato do seed inspecionado.
- `api-testes.txt`: saída da suíte API disponibilizada nesta rodada.
- `assinatura-desktop.png`, `assinatura-mobile.png` e `lotes-desktop.png`: capturas de apoio da execução funcional.

Para repetir o smoke, iniciar o servidor local pela rotina documentada na API e executar `site/test/portal-local.e2e.cjs`, disponibilizando Playwright via `NODE_PATH` e o navegador via `CHROME_BIN`. O teste usa dados fictícios e persiste alterações na fixture. Uma conta/avaliação local já expirada não é reaberta pelo teste; nesse caso é necessário um ambiente de teste novo ou a integração de cobrança em sandbox.

Na captura inicial ainda era necessário executar o build/test iOS no macOS; a atualização vinculada acima registra sua conclusão. O servidor fixture localhost contém uma conta técnica fictícia, não comprova autorização/RLS de duas organizações reais e não disponibiliza armazenamento externo, recuperação de senha, convites, SMTP ou cobrança real. Os testes Supabase completos estão registrados separadamente. Nenhuma compra de VPS/domínio ou publicação foi realizada nesta revisão.
