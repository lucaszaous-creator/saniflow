# Google Play Console: o que colar

O caminho do AAB (o Bopra sai como atualização do app Royal Manutenção, com o
pacote `com.royalhoteis.manutencao`, assinado no repositório
`royal-manutencao-mobile`) está em [`../play-store.md`](../play-store.md). Leia
a seção "Antes de enviar" de lá antes de tudo: quem tem o Royal Manutenção
recebe o Bopra como atualização.

Este arquivo traz os textos e as respostas dos formulários do Play Console,
levantados do código em 05/11/2026 (`android/app/src/main/AndroidManifest.xml`,
`android/app/build.gradle.kts` e o que o app envia à API). Não há SDK de
anúncio, análise ou relatório de falhas no app.

## 1. Página principal da loja (Presença na loja > Página principal)

| Campo | Valor |
| --- | --- |
| Nome do app (até 30) | `Bopra: segurança alimentar` (26) |
| Descrição curta (até 80) | `Etiquetas, validades, temperaturas e visitas da RDC 216 na cozinha profissional.` (80) |
| Ícone | 512 × 512 px, PNG de 32 bits: `site/brand/bopra-app-icon.png` reduzido (`sips -Z 512 site/brand/bopra-app-icon.png --out icone-play.png` no Mac ou `convert site/brand/bopra-app-icon.png -resize 512x512 icone-play.png`) |
| Gráfico de recursos | 1024 × 500 px, JPG ou PNG sem transparência. Não existe ainda: peça ao design no padrão da landing (fundo papel morno, logotipo e o título "Sua operação, em dia."), sem texto de preço |
| Capturas de tela do telefone | De 2 a 8; como gerar em [capturas.md](capturas.md) |
| Tablet de 7" e 10" | Opcional; o app abre em tablet, então vale incluir quando houver capturas |

**Descrição completa** (até 4.000):

```
O Bopra organiza a rotina de boas práticas da cozinha profissional: etiqueta do manipulado, validades, temperaturas, resfriamento e visitas técnicas, com a trilha que a vigilância sanitária pede.

ETIQUETA E VALIDADE
• Escolha o que foi produzido e quantas etiquetas: o Bopra calcula a validade pela regra do produto e registra o lote.
• Imprima na impressora térmica por Bluetooth, USB ou Wi-Fi, ou em PDF pela impressora do Android.
• Validades em semáforo (vencido, 48 horas, 7 dias) e avisos antes do vencimento.
• Reimpressão de vários lotes de uma vez, com o motivo registrado.
• O QR da etiqueta abre o resumo do lote.

TEMPERATURAS E RESFRIAMENTO
• Leituras por equipamento e por turno, com a faixa de cada um.
• Leitura fora da faixa vira pendência até a ação corretiva.
• Curva de resfriamento com previsão e aviso antes de estourar o prazo.

VISITA TÉCNICA
• Checklist da RDC 216/2004 em 48 itens, ou o modelo da sua consultoria.
• Foto da não conformidade com data, hora e local, plano de ação e assinatura.
• Pontuação da visita e comparação com a anterior.

FEITO PARA A COZINHA
• Funciona sem internet e sincroniza quando o sinal volta.
• Aparelho compartilhado pela equipe.
• Cada pessoa vê só o que o perfil dela permite.

O acesso é pela conta da sua empresa: a responsável técnica ou a gestão convida a equipe. Para conhecer antes, toque em "Explorar a cozinha de exemplo" na tela de entrada: os dados de exemplo ficam só no aparelho.

O Bopra é uma ferramenta de apoio. Os critérios, prazos e decisões técnicas continuam com a responsável técnica da unidade.
```

## 2. Configurações da loja

| Campo | Valor |
| --- | --- |
| Tipo | App |
| Categoria | Empresas (o `play-store.md` também aceita Produtividade; use a mesma escolha da App Store, Negócios) |
| Tags | Gestão de negócios; Produtividade |
| E-mail | `contato@bopra.com.br` |
| Site | `https://bopra.com.br/` |
| Telefone | Opcional |
| Política de privacidade | `https://bopra.com.br/privacidade.html` |

## 3. Conteúdo do app (Política > Conteúdo do app)

### Acesso ao app

Escolha **"Todas ou algumas funcionalidades estão restritas"** e cadastre uma
instrução. Desde 05/11/2026 a versão da loja não tem demonstração: apague a
instrução antiga "Demonstração" no mesmo envio, porque ela não funciona mais.

1. **Conta de revisão no servidor real.** Nome: `Conta de revisão`. Usuário e
   senha: `revisao-google@bopra.com.br` e a senha do gerenciador de senhas
   (como criar, semear e manter válida: [contas-de-revisao.md](contas-de-revisao.md)).
   Instruções:
   `Conta de uma organização de exemplo no servidor de produção (api.bopra.com.br), com unidade, equipamentos, produtos e registros de exemplo. O app não tem modo de demonstração. O Bopra é vendido só para empresas, que pedem a avaliação ou assinam pelo site e convidam a equipe; o app não cria conta nem vende nada. "Ainda não tem conta?", na tela de entrada, abre o formulário de contato do site.`

### Anúncios

**Não**, o app não tem anúncios.

### Classificação de conteúdo (questionário IARC)

| Pergunta | Resposta |
| --- | --- |
| Categoria | Todos os outros tipos de app (utilitário, produtividade) |
| Violência, medo, sexualidade, linguagem imprópria | Não |
| Substâncias controladas (álcool, tabaco, drogas) | Não |
| Jogos de azar, apostas | Não |
| Usuários podem interagir ou trocar conteúdo | Sim: os membros de uma mesma empresa veem os registros e as fotos uns dos outros. Não há chat nem conteúdo público |
| Compartilha a localização atual com outros usuários | Não (a localização fica gravada na foto de evidência, não é compartilhada em tempo real) |
| Compras digitais | Não |
| Resultado esperado | Livre (L) / PEGI 3, com o aviso "Usuários interagem" |

### Público-alvo e conteúdo

- **Faixa etária:** só **18 anos ou mais** (uso profissional).
- O app **não** foi feito para crianças e não atrai crianças.

### Segurança dos dados

**Coleta e compartilhamento:**

| Pergunta | Resposta |
| --- | --- |
| O app coleta ou compartilha algum dos tipos de dados exigidos? | Sim |
| Todos os dados coletados são criptografados em trânsito? | Sim (HTTPS) |
| Os usuários podem pedir a exclusão dos dados? | Sim. Link: `https://bopra.com.br/privacidade.html#direitos` (pedido pelo e-mail de contato; a política responde em até 15 dias) |
| O app permite criar conta? | Não: a conta é criada por convite da empresa no portal web. Se o formulário exigir o link de exclusão de conta mesmo assim, use o mesmo endereço acima |

Os dados abaixo são **coletados** (enviados ao servidor do Bopra) e **não
compartilhados** (o Bopra não os entrega a terceiros; provedores que hospedam o
serviço em nome do Bopra não contam como compartilhamento no Play). Nenhum é
processado de forma efêmera.

| Categoria > tipo | Coletado | Obrigatório ou opcional | Finalidade | Origem no app |
| --- | --- | --- | --- | --- |
| Informações pessoais > Nome | Sim | Obrigatório | Funcionalidade do app; gerenciamento da conta | Conta e autoria dos registros e das etiquetas |
| Informações pessoais > Endereço de e-mail | Sim | Obrigatório | Funcionalidade do app; gerenciamento da conta | Login e recuperação de senha |
| Informações pessoais > IDs de usuário | Sim | Obrigatório | Funcionalidade do app; gerenciamento da conta | Identificador da conta no Bopra |
| Local > Local aproximado | Sim | Opcional | Funcionalidade do app | Gravado na foto e na visita (o Android concede o aproximado junto com o preciso) |
| Local > Local preciso | Sim | Opcional | Funcionalidade do app | Gravado na foto da não conformidade e no registro da visita, só com o app aberto |
| Fotos e vídeos > Fotos | Sim | Opcional | Funcionalidade do app | Foto de evidência da visita e da não conformidade |
| Arquivos e documentos > Arquivos e documentos | Sim | Opcional | Funcionalidade do app | PDF de alvará, laudo, certificado ou POP enviado pela tela "Cadastrar documento" |
| Atividade no app > Outros conteúdos gerados pelo usuário | Sim | Obrigatório | Funcionalidade do app | Lotes, temperaturas, visitas, respostas de checklist, assinatura |
| IDs do dispositivo ou outros > IDs do dispositivo ou outros | Sim | Obrigatório | Funcionalidade do app | Identificador aleatório gerado pelo app (`IdentidadeDoAparelho`), para reservar a faixa de números de lote; não é o ID de publicidade |

**Não coletados:** informações financeiras (a assinatura é paga pela empresa no
portal web), saúde e fitness, mensagens, áudio, contatos, agenda, histórico de
navegação, pesquisa, apps instalados, informações e desempenho do app
(diagnósticos), dados de uso.

### Permissões que pedem declaração

**Serviços em primeiro plano** (Política > Conteúdo do app > Permissões de
serviço em primeiro plano). O Play pede uma descrição e um vídeo curto de cada
uso (grave a tela do celular fazendo o fluxo):

| Tipo | Serviço | Texto para colar | Vídeo |
| --- | --- | --- | --- |
| `specialUse` | `ServicoDeResfriamento` | `Acompanha a curva de resfriamento de um alimento enquanto a cozinha mede a temperatura: mostra o tempo restante e avisa antes de o prazo estourar, mesmo com a tela desligada. O registro da temperatura no resfriamento é exigido pela norma sanitária (RDC 216/2004). O serviço começa quando a pessoa inicia um resfriamento e termina quando ela o conclui.` | Temperaturas > iniciar resfriamento > notificação com o tempo |
| `connectedDevice` | `ServicoDeImpressao` | `Envia as etiquetas à impressora térmica conectada por Bluetooth, USB ou Wi-Fi e mantém a conexão até a última etiqueta sair, mesmo se a pessoa trocar de tela. Começa quando a pessoa toca em Imprimir e termina com a fila.` | Produção > Imprimir com a impressora pareada |

**Bluetooth:** o app só usa impressora já pareada (`BLUETOOTH_CONNECT`); não
varre o ambiente e não pede `BLUETOOTH_SCAN` nem localização para isso.

**Notificações promovidas** (`POST_PROMOTED_NOTIFICATIONS`): destacam a
notificação do resfriamento e da impressão em andamento. Não pede formulário,
mas se a revisão perguntar, é esse o uso.

### Outras declarações

| Formulário | Resposta |
| --- | --- |
| App de notícias | Não |
| App governamental | Não |
| Recursos financeiros | Nenhum |
| Saúde | Não é app de saúde |
| ID de publicidade | O app não usa o ID de publicidade |

## 4. Países e preço

- **Preço:** Gratuito, sem compra no app.
- **Países:** Brasil.

## 5. Depois de aprovado

Siga a seção 4 de [`../play-store.md`](../play-store.md): teste interno,
produção com lançamento gradual.
