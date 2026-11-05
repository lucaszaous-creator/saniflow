# Páginas legais e termos a aprovar

As páginas legais do site (`site/privacidade.html`, `site/termos.html`,
`site/es/privacidad.html` e `site/es/terminos.html`) estão completas e leem como
texto definitivo, em português e em espanhol, **sem** razão social, CNPJ,
endereço, nome de encarregado ou cidade de foro:

- quem oferece o serviço é "a equipe Bopra", pelo site e pelos aplicativos;
- o encarregado pelo tratamento de dados (art. 41 da LGPD) é exercido pelo
  atendimento de privacidade, no e-mail de contato que o `instalar.sh` põe nas
  páginas a partir do domínio;
- o foro é o do domicílio do cliente contratante, que não depende de cidade fixa.

O teste `ferramentas/testar-publicacao.mjs` reprova qualquer marcador
"[a preencher]" que volte a aparecer nessas páginas.

## Se um dia quiser publicar os dados da empresa

O mecanismo fica pronto: coloque `<span data-empresa="campo"></span>` no trecho
da página e preencha o campo em `site/dados-da-empresa.json` (`razao_social`,
`cnpj`, `endereco`, `foro` ou `encarregado`). A publicação
(`ferramentas/publicar-site.mjs`) troca o marcador pelo valor nas páginas, confere
os dígitos do CNPJ (numérico ou alfanumérico) e aceita `dispensado` no
encarregado. Com o marcador na página e o campo vazio, a página sai com
"[a preencher]" e o `configurar-pagamento.sh` recusa o modo real da Stripe.

## 3. Termos para aprovar

Os prazos e as regras abaixo foram escritos como proposta. Aprove ou troque cada
um, de preferência com o advogado, antes de vender. Para trocar, diga o novo
valor: o texto muda nas duas línguas e, quando o prazo também está no sistema,
no código (coluna "No sistema").

| Item | Texto atual | Onde está | No sistema | Aprovado? / Trocar para |
| --- | --- | --- | --- | --- |
| Aviso de reajuste | Reajuste avisado com pelo menos **30 dias** de antecedência, valendo a partir do período seguinte | Termos §4 | Não (é processo) | |
| Reembolso no cancelamento | Cancelamento vale no fim do período pago, **sem reembolso proporcional** do mês em curso, salvo quando a lei exigir | Termos §5 | Portal da Stripe com cancelamento no fim do período (`configurar-stripe.mjs`) | |
| Troca de plano | A diferença proporcional ao restante do período entra na **fatura seguinte** | Termos §4 | Portal da Stripe com `create_prorations` | |
| Tolerância de pagamento | Nos **7 dias** seguintes à falha do pagamento, tudo funciona; depois, novos registros ficam bloqueados até a regularização. Consulta, histórico, pendências e exportação continuam sempre disponíveis | Termos §4 e §10 | Regra da assinatura na API (implementada à parte) | Decidido em 05/11/2026 |
| Limite de responsabilidade | Total limitado ao valor pago nos **12 meses** anteriores ao fato; sem lucros cessantes nem danos indiretos; não vale para dolo ou culpa grave | Termos §11 | Não | |
| Pedidos de titulares | Resposta em até **15 dias** | Privacidade §9 | Não (é processo: atendimento pelo e-mail de contato) | |
| Registros de acesso | Guardados por **6 meses** (Marco Civil, art. 15) | Privacidade §6 | `infra/deploy/guardar-registros.sh`, todo dia (ver abaixo) | |
| Backups | Diários, guardados por **14 dias**; dado excluído some dos backups quando o ciclo se completa | Privacidade §6 e Termos §10 | `infra/deploy/backup.sh` (`BOPRA_BACKUP_DIAS=14`) | |
| Avaliação | **14 dias**, uma vez por organização, sem cartão | Termos §3 | Sim (avaliação da organização) | |
| Foro | Domicílio do cliente contratante, ressalvado outro foro garantido por lei | Termos §13 | Não | |
| Idioma que prevalece | Na versão em espanhol, prevalece a versão em português | `es/terminos.html` §12 | Não | |

> **Registros de acesso.** A política promete guardar os registros de acesso
> por 6 meses, como o Marco Civil exige do provedor de aplicação. O Docker só
> mantém 30 MB por serviço, então `infra/deploy/guardar-registros.sh` copia todo
> dia, às 00:23, o registro do dia anterior da API (data, hora, método, caminho
> e IP) e do proxy para `/var/log/bopra/acessos`, comprimido e legível só pelo
> root, e apaga o que passou de 190 dias. O instalador agenda o script, e o job
> de instalação do CI confere que o arquivo sai com o IP das requisições.

## 4. Revisão jurídica

Com os termos aprovados, peça a um advogado a revisão das
quatro páginas publicadas. Registre aqui:

| Data | Advogado(a) e OAB | Versão revisada (data no topo das páginas) | Observações |
| --- | --- | --- | --- |
| | | | |

Quando o texto mudar, troque a data da versão no topo de cada página e o
`dateModified` do bloco JSON-LD.
