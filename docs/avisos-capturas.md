# Capturas da Live Activity e da Live Update (seção Avisos do site)

A seção **Avisos** da landing ("O aviso chega onde a equipe está") mostra hoje
dois celulares desenhados em HTML e CSS. Este documento diz como tirar as
imagens reais, o que sai e como a seção deve apresentá-las. A integração no
`site/` fica para depois de as capturas existirem.

## O que é real em cada imagem

| Plataforma | Como sai | O que é do aplicativo | O que não é |
| --- | --- | --- | --- |
| Android | `screencap` do próprio emulador com Android 16 (`CapturasDoAvisoTest`) | Tudo: a notificação é publicada pelos mesmos construtores de `Notificacoes.kt` que o serviço usa, e quem desenha a pastilha e a aba é a interface do sistema | Nada. A barra de status usa o modo de demonstração do sistema (relógio 15:43, bateria cheia) |
| iOS | `ImageRenderer` em @3x das vistas de `ios/SaniflowWidgets/AoVivo/VistasAoVivo.swift` (`CapturasDoAoVivoTests`) | O conteúdo inteiro: são as vistas que a extensão entrega ao sistema, com o estado de amostra | A moldura: o cartão arredondado da tela de bloqueio e o contorno preto da ilha são aproximações do que o iOS desenha em volta. A contagem aparece parada no instante da cena; no aparelho ela anda sozinha |

A cena é a mesma nas duas plataformas e nos testes de unidade: **frango
desfiado, lote L-2511-04, de 65 °C a 4 °C em duas horas, começando às 14:30**
(prazo às 16:30), na Cozinha Central. São dados de demonstração.

## Como gerar

### No CI (recomendado)

Actions > **Verificação** > **Run workflow**, no ramo desejado:

- **`capturas_android`**: roda só o job `android-capturas` (emulador com
  Android 16, `google_apis`, Pixel 6). Artefato **`bopra-android-capturas`**,
  3 dias.
- **`capturas_ios`**: o passo "Fotografar as telas principais" do job do iOS
  roda, no iPhone 16, as telas do app e também `CapturasDoAoVivoTests`.
  Artefato **`bopra-ios-capturas`**, 3 dias, pasta `iPhone/`.

Os dois podem ser marcados juntos. Nenhum dos dois roda em PR nem no push para
a main.

O artefato do iOS sai do `xcresulttool export attachments`: os arquivos vêm
com nome de identificador, e o `manifest.json` da pasta liga cada um ao nome
legível. Para renomear:

```bash
cd iPhone
jq -r '.[].attachments[] | "\(.exportedFileName)\t\(.suggestedHumanReadableName)"' manifest.json |
  while IFS=$'\t' read -r arquivo nome; do mv "$arquivo" "$nome"; done
```

(O `suggestedHumanReadableName` pode vir com um sufixo numérico do Xcode; o
começo do nome é o da tabela abaixo.)

### Na máquina

Android, com um emulador ou aparelho com Android 16 ligado:

```bash
cd android
./gradlew connectedDebugAndroidTest \
  -Pandroid.testInstrumentationRunnerArguments.class=br.com.saniflow.CapturasDoAvisoTest \
  -Pandroid.testInstrumentationRunnerArguments.capturas=1
adb pull /data/local/tmp/bopra-capturas/. capturas/
adb logcat -d -s BopraCapturas:I > capturas/diagnostico.txt
```

iOS, num Mac com Xcode:

```bash
cd ios && xcodegen generate
xcodebuild test -project Bopra.xcodeproj -scheme Saniflow \
  -destination 'platform=iOS Simulator,name=iPhone 16,OS=latest' \
  -resultBundlePath build/AoVivo.xcresult \
  -only-testing:SaniflowTests/CapturasDoAoVivoTests
xcrun xcresulttool export attachments --path build/AoVivo.xcresult --output-path build/AoVivo
```

Sem o argumento `capturas=1`, o teste do Android se pula (é o que acontece nas
fatias normais do `android-aparelho`, em Android 14). O teste do iOS roda em
toda rodada do app e confere que cada vista desenha no tamanho certo e que a
da tela de bloqueio cabe nos 160 pt que o sistema concede.

### Se a pastilha do Android não aparecer

A pastilha na barra de status e o destaque da notificação promovida dependem da
versão da interface do sistema na imagem do emulador. O `diagnostico.txt` diz
o que o sistema respondeu: `canPostPromotedNotifications` e
`hasPromotableCharacteristics` precisam vir `true` (o teste falha se a
notificação perder os requisitos da promoção). Se vierem `true` e a pastilha
não estiver na imagem, a imagem do sistema ainda não traz o desenho da Live
Update: troque o `API_EMULADOR` do job pela versão mais nova do Android 16 que
o `sdkmanager --list` oferecer (as revisões trimestrais, como `36.1`, vêm com
outro número) e rode de novo.

Em 05/11/2026 a imagem `android-36` (a primeira versão do Android 16) devolveu
`canPostPromotedNotifications=false` e `hasPromotableCharacteristics=false`
com a notificação do app atendendo a todos os requisitos: a Live Update só
existe a partir do Android 16 QPR1. O job usa `android-36.1`. Num aparelho com
o Android 16 inicial a notificação continua aparecendo, só que como uma
notificação comum em andamento.

## O que sai

### Android — `bopra-android-capturas`

Tela inteira do Pixel 6: **1080 × 2400 px** (411 × 914 dp, densidade 2,625).

| Arquivo | O que mostra |
| --- | --- |
| `android-barra-de-status.png` | Tela inicial com a pastilha `47 min` na barra de status |
| `android-aba-no-prazo.png` | Aba aberta: a Live Update no topo (barra azul, botão Registrar medição), o alerta de validade e a medição pendente embaixo |
| `android-aba-perto-do-limite.png` | Mesma aba, barra âmbar, "No ritmo atual chega a 4 °C às 17:15, depois do prazo de 16:30" |
| `android-aba-fora-do-prazo.png` | Barra coral, "Prazo de 16:30 passou há 12 min · meça e registre" |
| `android-barra-de-status-fora-do-prazo.png` | Pastilha `+12 min` |
| `android-aba-concluido.png` | O aviso final, "Chegou a 3,8 °C às 16:18, dentro do prazo de 16:30" |
| `android-aba-no-prazo-escuro.png` | A aba no tema escuro do sistema |
| `diagnostico.txt` | Versão do Android e o que o sistema disse da promoção |

Para a página, recorte: a barra de status nos primeiros **~140 px** de altura;
a Live Update da aba do topo da notificação até o fim do botão (a altura muda
com a versão do sistema, então o recorte é feito olhando a imagem).

### iOS — `bopra-ios-capturas/iPhone`

PNG em @3x com fundo transparente fora da forma.

| Arquivo | Tamanho (px) | O que mostra |
| --- | --- | --- |
| `ios-bloqueio-no-prazo.png` | 1083 × até 480 | Tela de bloqueio: selo "No prazo", 21 °C, barra azul, "Chegar a 4 °C até 16:30", 47:00 restantes, botão Registrar medição |
| `ios-bloqueio-perto-do-limite.png` | 1083 × até 480 | Selo âmbar, "No ritmo atual, 4 °C às 17:15" |
| `ios-bloqueio-fora-do-prazo.png` | 1083 × até 480 | Selo coral cheio, temperatura em coral, "Prazo de 16:30 estourado", atraso 12:00 |
| `ios-bloqueio-concluido.png` | 1083 × até 480 | Selo "Concluído", 3,8 °C, barra menta cheia, sem botão |
| `ios-ilha-expandida-no-prazo.png` | 1113 × ~480 | Dynamic Island expandida |
| `ios-ilha-expandida-fora-do-prazo.png` | 1113 × ~480 | Idem, fora do prazo |
| `ios-ilha-expandida-concluido.png` | 1113 × ~420 | Idem, concluído |
| `ios-ilha-compacta-no-prazo.png` (e `-perto-do-limite`, `-fora-do-prazo`) | 750 × 111 | Ilha compacta: a marca e a contagem (fora do prazo, o atraso `12:00` em coral) |
| `ios-ilha-minima-no-prazo.png` (e as outras) | 111 × 111 | Ilha mínima: anel da queda de temperatura |
| `ios-bloqueio-visita-em-andamento.png`, `ios-bloqueio-visita-relatorio-enviado.png` | 1083 × até 480 | Visita técnica na tela de bloqueio |

As telas do app que o `capturas_ios` já tirava continuam na mesma pasta.

## Como a seção Avisos deve apresentar

### O conteúdo precisa mudar junto

A seção hoje promete "uma leitura fora da faixa vira uma atividade ao vivo"
(Geladeira 2 a 7,8 °C, etapas Leitura, Pendência, Ação, botão "Silenciar 1 h").
**Os aplicativos não têm isso.** A Live Activity e a Live Update que existem
são as do **resfriamento em andamento**; a leitura fora da faixa vira uma
pendência no aplicativo e um alerta de medição, e o lote perto do vencimento
vira notificação comum. O design system pede que o conteúdo de marketing
corresponda a telas e fluxos que existem, então o texto acompanha as imagens:

**Parágrafo (pt):** O resfriamento em andamento fica à vista fora do
aplicativo: na tela de bloqueio e na Dynamic Island do iPhone, e na barra de
status do Android. Meia hora antes do prazo o aviso muda de cor; quando a
medição final é registrada, ele mostra o resultado e sai.

**Parágrafo (es):** El enfriamiento en curso queda a la vista fuera de la
aplicación: en la pantalla de bloqueo y en la Dynamic Island del iPhone, y en
la barra de estado de Android. Media hora antes del plazo el aviso cambia de
color; cuando se registra la medición final, muestra el resultado y se cierra.

**Itens da lista**

| pt | es |
| --- | --- |
| **Live Activity no iOS.** Produto, temperatura, quanto já esfriou e quanto falta para o prazo, na tela de bloqueio e na Dynamic Island. | **Live Activity en iOS.** Producto, temperatura, cuánto ya se enfrió y cuánto falta para el plazo, en la pantalla de bloqueo y en la Dynamic Island. |
| **Live Update no Android.** O tempo que falta na barra de status; na aba de notificações, a queda de temperatura e o botão Registrar medição. | **Live Update en Android.** El tiempo restante en la barra de estado; en el panel de notificaciones, la caída de temperatura y el botón Registrar medición. |
| **Alerta de vencimento.** O lote perto do prazo avisa com o dia e a hora em que vence. | **Alerta de vencimiento.** El lote cerca del plazo avisa con el día y la hora en que vence. |
| **Encerra com o resultado.** A temperatura final e a hora ficam no aviso por alguns minutos e no registro. | **Cierra con el resultado.** La temperatura final y la hora quedan en el aviso unos minutos y en el registro. |

**Nota:** "Capturas dos aplicativos com dados de demonstração." / "Capturas de
las aplicaciones con datos de demostración."

### Composição

Sem moldura de celular desenhada: as imagens já são o que o aparelho mostra.

1. **iPhone (coluna da esquerda).** Um painel `noite` liso (o cartão escuro da
   seção, raio `raio4`), com a `ios-ilha-compacta-no-prazo.png` centrada no
   alto e, abaixo, a `ios-bloqueio-no-prazo.png`. Em largura de celular, só a
   tela de bloqueio. Exibir a tela de bloqueio a **361 px** de largura CSS
   (`srcset` com o PNG de 1083 px como `3x`) e a ilha compacta a **250 px**.
2. **Android (coluna da direita).** O recorte da barra de status de
   `android-barra-de-status.png` sobre o recorte da Live Update de
   `android-aba-no-prazo.png`, os dois com raio `raio3` e borda `linha`,
   exibidos a **360 px** de largura CSS (as imagens têm 1080 px, `3x`).
3. **Estágios (opcional, abaixo das duas colunas).** Três miniaturas da tela de
   bloqueio do iOS lado a lado — no prazo, perto do limite, fora do prazo —
   com a legenda de cada uma. Em celular, viram uma rolagem horizontal ou só a
   primeira.

As imagens vão em `site/assets/avisos/` (ou onde o site guarda as capturas de
`conferir-telas.py`), convertidas para WebP com o PNG de reserva, com `width`
e `height` declarados e `loading="lazy"`.

### Legendas e texto alternativo

| Imagem | Legenda pt | Legenda es | `alt` pt | `alt` es |
| --- | --- | --- | --- | --- |
| `ios-bloqueio-no-prazo` | Tela de bloqueio do iPhone: o resfriamento no prazo, com a contagem até as 16:30. | Pantalla de bloqueo del iPhone: el enfriamiento dentro del plazo, con la cuenta regresiva hasta las 16:30. | Live Activity do Bopra na tela de bloqueio: Frango desfiado a 21 °C, alvo 4 °C, no prazo, 47 minutos restantes, botão Registrar medição. | Live Activity de Bopra en la pantalla de bloqueo: pollo desmechado a 21 °C, objetivo 4 °C, dentro del plazo, 47 minutos restantes, botón Registrar medición. |
| `ios-ilha-compacta-no-prazo` | Na Dynamic Island, a marca e o tempo que falta. | En la Dynamic Island, la marca y el tiempo restante. | Dynamic Island com a marca do Bopra e 47:00 restantes. | Dynamic Island con la marca de Bopra y 47:00 restantes. |
| `ios-bloqueio-perto-do-limite` | Meia hora antes do prazo, ou no ritmo lento, o aviso fica âmbar. | Media hora antes del plazo, o con ritmo lento, el aviso se pone ámbar. | Live Activity em âmbar: no ritmo atual, 4 °C só às 17:15. | Live Activity en ámbar: al ritmo actual, 4 °C recién a las 17:15. |
| `ios-bloqueio-fora-do-prazo` | Prazo estourado: o selo fica cheio e o atraso começa a contar. | Plazo vencido: el sello se llena y empieza a contar el retraso. | Live Activity fora do prazo: 30 °C, prazo de 16:30 estourado, atraso de 12 minutos. | Live Activity fuera de plazo: 30 °C, plazo de las 16:30 vencido, 12 minutos de retraso. |
| `ios-bloqueio-concluido` | Concluído: a temperatura final fica alguns minutos e o aviso sai. | Concluido: la temperatura final queda unos minutos y el aviso se cierra. | Live Activity concluída: chegou a 3,8 °C às 16:18, dentro do prazo. | Live Activity concluida: llegó a 3,8 °C a las 16:18, dentro del plazo. |
| `android-barra-de-status` (recorte) | Na barra de status do Android, o tempo que falta para o prazo. | En la barra de estado de Android, el tiempo que falta para el plazo. | Barra de status do Android com a pastilha do Bopra marcando 47 min. | Barra de estado de Android con la pastilla de Bopra marcando 47 min. |
| `android-aba-no-prazo` (recorte) | Na aba de notificações, a queda de temperatura e o botão para registrar a medição. | En el panel de notificaciones, la caída de temperatura y el botón para registrar la medición. | Live Update do Bopra: Frango desfiado a 21 °C, chegar a 4 °C até 16:30, faltam 47 min, barra de progresso e botão Registrar medição. | Live Update de Bopra: pollo desmechado a 21 °C, llegar a 4 °C antes de las 16:30, faltan 47 min, barra de progreso y botón Registrar medición. |

Os textos dentro das imagens são em português (o aplicativo não tem tradução);
na página em espanhol, só a legenda e o `alt` mudam.
