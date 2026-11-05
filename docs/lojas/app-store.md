# App Store Connect: o que colar

Tudo o que o App Store Connect pede para o Bopra no iPhone e no iPad, pronto para
copiar. Os textos de loja estão em português do Brasil, a única língua do app. As
notas para o revisor estão em inglês, que é o que a equipe de revisão lê.

Antes de enviar, rode a skill `app-store-review` e registre o resultado em
`docs/` (CLAUDE.md). A última revisão está em
[`revisao-app-store-2026-11-04.md`](../revisao-app-store-2026-11-04.md).

Os limites de caracteres foram conferidos com `python3 -c 'print(len("..."))'`.

## 1. Informações do app (App Information)

| Campo | Valor |
| --- | --- |
| Nome (até 30) | `Bopra: segurança alimentar` (26) |
| Subtítulo (até 30) | `Etiquetas, validades e RDC 216` (30) |
| Bundle ID | `br.com.bopra` (`ios/project.yml`) |
| SKU | `bopra-ios` (qualquer texto único; só a conta vê) |
| Idioma principal | Português (Brasil) |
| Categoria principal | Negócios |
| Categoria secundária | Produtividade |
| Direitos de conteúdo | "Não, o app não contém, mostra nem acessa conteúdo de terceiros." |
| Política de privacidade (URL) | `https://bopra.com.br/privacidade.html` |
| Termos (EULA) | Padrão da Apple. Os termos do serviço estão em `https://bopra.com.br/termos.html` e valem para a empresa contratante. |

## 2. Página da versão

**Texto promocional** (até 170; pode mudar sem nova versão):

```
Etiquete lotes, acompanhe validades e temperaturas e faça visitas técnicas com checklist da RDC 216, mesmo sem internet. Para cozinhas profissionais e suas RTs.
```

**Descrição** (até 4.000):

```
O Bopra organiza a rotina de boas práticas da cozinha profissional: etiqueta do manipulado, validades, temperaturas, resfriamento e visitas técnicas, com a trilha que a vigilância sanitária pede.

ETIQUETA E VALIDADE
• Escolha o que foi produzido e quantas etiquetas: o Bopra calcula a validade pela regra do produto e registra o lote.
• Imprima na impressora térmica por Bluetooth ou Wi-Fi, ou em PDF pelo AirPrint.
• Validades em semáforo (vencido, 48 horas, 7 dias) e avisos antes do vencimento.
• Reimpressão de vários lotes de uma vez, com o motivo registrado.
• O QR da etiqueta abre o resumo do lote.

TEMPERATURAS E RESFRIAMENTO
• Leituras por equipamento e por turno, com a faixa de cada um.
• Leitura fora da faixa vira pendência até a ação corretiva.
• Curva de resfriamento com previsão e aviso antes de estourar o prazo, também na Tela Bloqueada.

VISITA TÉCNICA
• Checklist da RDC 216/2004 em 48 itens, ou o modelo da sua consultoria.
• Foto da não conformidade com data, hora e local, plano de ação e assinatura.
• Pontuação da visita e comparação com a anterior.

FEITO PARA A COZINHA
• Funciona sem internet e sincroniza quando o sinal volta.
• Aparelho compartilhado pela equipe, com desbloqueio por Face ID.
• Cada pessoa vê só o que o perfil dela permite.

O acesso é pela conta da sua empresa: a responsável técnica ou a gestão convida a equipe. Para conhecer o Bopra, peça a avaliação de 14 dias ou uma conversa em bopra.com.br.

O Bopra é uma ferramenta de apoio. Os critérios, prazos e decisões técnicas continuam com a responsável técnica da unidade.
```

**Palavras-chave** (até 100, separadas por vírgula, sem espaço depois da vírgula):

```
etiqueta,validade,lote,nutricionista,cozinha,temperatura,appcc,boas práticas,checklist,vigilância
```

(97 caracteres. Não repita palavras do nome e do subtítulo: a Apple já as indexa.)

| Campo | Valor |
| --- | --- |
| URL de suporte | `https://bopra.com.br/#contato` |
| URL de marketing | `https://bopra.com.br/` |
| Copyright | `2026 ` + a razão social de `site/dados-da-empresa.json` ([dados-da-empresa.md](../dados-da-empresa.md)) |
| Versão | A do `MARKETING_VERSION` do build enviado |

## 3. Classificação etária

Responda assim no questionário (resultado esperado: **4+**):

| Pergunta | Resposta |
| --- | --- |
| Violência de desenho ou fantasia; violência realista; violência gráfica prolongada | Nenhuma |
| Conteúdo sexual ou nudez; temas maduros ou sugestivos; palavrões ou humor grosseiro; horror ou medo | Nenhum |
| Informações médicas ou de tratamento | Nenhuma (segurança de alimentos na cozinha não é orientação médica) |
| Álcool, tabaco ou drogas; jogos de azar simulados; concursos | Nenhum |
| Acesso irrestrito à web | Não. O app só abre as páginas do próprio site (privacidade e termos) no Safari |
| Conteúdo gerado por usuários compartilhado com outros usuários | Não. Os registros e as fotos ficam dentro da conta da empresa, visíveis só para os membros convidados por ela; não há perfil público nem conteúdo aberto |
| Mensagens ou chat | Não. O mural só mostra avisos publicados pela gestão no portal; no app a pessoa lê e confirma a leitura |
| Publicidade | Não |
| Controles parentais; verificação de idade | Não |

## 4. Privacidade do app (ficha de privacidade)

Levantado do código em 05/11/2026: `ios/Privacidade/App/PrivacyInfo.xcprivacy`
(sem rastreamento; só `UserDefaults` como API de motivo declarado), as
permissões de `ios/project.yml` e o que o app envia à API. Não há SDK de
análise, anúncio ou relatório de falhas.

**"Você ou seus parceiros coletam dados deste app?"** Sim.

| Tipo de dado (nome no App Store Connect) | Coletado? | Ligado à pessoa? | Usado para rastrear? | Finalidade | De onde vem |
| --- | --- | --- | --- | --- | --- |
| Informações de contato > Nome | Sim | Sim | Não | Funcionalidade do app | Conta do usuário; autoria de cada registro e da etiqueta |
| Informações de contato > Endereço de e-mail | Sim | Sim | Não | Funcionalidade do app | Login e recuperação de senha |
| Localização > Localização precisa | Sim | Sim | Não | Funcionalidade do app | Gravada na foto da não conformidade e no registro da visita, só com o app aberto |
| Conteúdo do usuário > Fotos ou vídeos | Sim | Sim | Não | Funcionalidade do app | Foto de evidência da visita e da não conformidade (só foto, sem vídeo) |
| Conteúdo do usuário > Outro conteúdo do usuário | Sim | Sim | Não | Funcionalidade do app | Registros de trabalho: lotes, temperaturas, visitas, respostas de checklist, assinatura da visita |
| Identificadores > ID do usuário | Sim | Sim | Não | Funcionalidade do app | Identificador da conta no Bopra |
| Identificadores > ID do dispositivo | Sim | Sim | Não | Funcionalidade do app | Identificador gerado pelo app no aparelho, para reservar a faixa de números de lote (não é o identificador de publicidade) |

**Não coletados:** saúde e condicionamento físico, informações financeiras (a
assinatura é paga pela empresa no portal web, nunca no app), contatos, histórico
de navegação, histórico de busca, dados de uso, diagnósticos, compras, dados
sensíveis, outros dados. Face ID é verificado pelo próprio iPhone e o Bopra não
recebe nada; o Bluetooth e a rede local só enviam a etiqueta à impressora.

Se entrar um SDK de análise ou de falhas, ou API de motivo declarado nova (data
de arquivo, espaço em disco, tempo de boot), atualize esta tabela e o
`PrivacyInfo.xcprivacy` antes do envio.

## 5. Conformidade de exportação

O `Info.plist` declara `ITSAppUsesNonExemptEncryption = false`: o app só usa o
HTTPS do sistema. O App Store Connect não pergunta nada a cada build. Se
perguntar, responda **"Nenhum dos algoritmos mencionados acima"** / uso apenas de
criptografia isenta (HTTPS padrão do sistema operacional).

## 6. Informações para a revisão (App Review)

**Contato:** nome, telefone e e-mail de quem responde à Apple (a dona ou quem
ela indicar). Use o e-mail de contato do domínio.

**Login necessário:** Sim. O app da loja não tem demonstração (05/11/2026): a
Apple entra com uma conta de revisão numa organização própria, na produção, com
dados de exemplo. Como criar, semear, manter válida e onde colar:
[contas-de-revisao.md](contas-de-revisao.md). Cole o e-mail e a senha nos campos
"Nome de usuário" e "Senha" e marque "Login necessário"; a senha nunca entra no
repositório. Nas notas abaixo, troque `KITCHEN-USERNAME` e `KITCHEN-PASSWORD`
pela conta da cozinha só no App Store Connect, na hora de colar.

**Notas** (cole em inglês):

```
Bopra is a food-safety tool for professional kitchens in Brazil: food labels with expiry dates, temperature logs, cooling curves and technical inspection checklists (Anvisa RDC 216/2004). The app is in Portuguese (Brazil) only.

HOW TO REVIEW
Sign in with the username and password provided in the sign-in fields. The account belongs to a sample organization created for this review on our production server (https://api.bopra.com.br), with sample units, equipment, products and records. There is no demo mode in the app.
1) The review account is a technical lead (tabs "Início", "Agenda", "Visitas", "Ações", "Mais"): "Visitas" has the RDC 216 inspection checklist; "Agenda" has a scheduled visit.
2) Kitchen staff view, with a second account of the same organization: KITCHEN-USERNAME / KITCHEN-PASSWORD. Its tabs are "Início", "Produção", "Validades", "Temperaturas", "Mais".
   - "Produção" tab: choose products, add labels, "Revisar e imprimir" (prints by PDF/AirPrint when no thermal printer is set).
   - "Validades" tab: expiry traffic light; "Selecionar", pick lots, then "Reimprimir" to reprint labels.
   - "Temperaturas" tab: readings and cooling process.
3) "Ainda não tem conta?" on the sign-in screen opens the contact form on our website (https://bopra.com.br/#contato), where a company asks for the 14-day trial or a meeting. The Bopra team then creates the organization; nothing is sold or created in the app.

BUSINESS MODEL (Guideline 3.1.3(c), Enterprise Services)
Bopra is sold only to businesses (food service companies and consultancies), never to individual consumers. The organization subscribes on our web portal (app.bopra.com.br) and invites its staff, who receive an e-mail invitation. The app has no account creation, no purchase and no price; staff sign in with the account their employer created. The only outbound link for people without an account is the contact form on our website.

PERMISSIONS
- Camera: photo of a non-conformity during an inspection; date, time and location are stamped on the photo.
- Location (when in use): stored with the inspection photo and the visit record, to prove where the inspection happened.
- Photo library (add only): only when the user chooses to save a photo or report.
- Face ID: unlocks the app on a device shared by the kitchen team.
- Notifications: expiry, temperature and cooling alerts.
- Bluetooth and local network: send labels to a thermal label printer (Bluetooth LE or Wi-Fi). Scanning starts only when the user taps "Procurar impressoras". A physical printer is needed for this path; without one, the same flow prints a PDF through AirPrint.

OTHER
- Live Activities show the cooling process and visit sync.
- The QR code on each label opens https://app.bopra.com.br/l/<lot>, which also opens the lot in the app (Associated Domains).
```

**Anexo opcional:** um vídeo curto (Gravação de Tela do iPhone) entrando com a
conta de revisão e percorrendo Visitas, Produção e Validades ajuda quando a
revisão pergunta como usar.

## 7. Preço e disponibilidade

- **Preço:** Gratuito (sem compra no app).
- **Disponibilidade:** Brasil. Os outros países podem esperar a tradução.
- **Distribuição:** pública na App Store. Uma alternativa, se a Apple contestar
  o modelo de venda, é a distribuição como app personalizado (Apple Business
  Manager) para cada empresa cliente.

## 8. Capturas de tela

Tamanhos exigidos e como gerar: [capturas.md](capturas.md).
