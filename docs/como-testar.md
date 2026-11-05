# Como testar os aplicativos

O produto ainda não está nas lojas e o servidor de produção não está no ar. Isso
não impede o teste: os dois aplicativos são **offline-first** e trazem uma base
de demonstração completa, com unidades, produtos, lotes em todas as faixas do
semáforo, documentos, ficha técnica e duas visitas encerradas.

A entrada de demonstração é um caminho separado e rotulado na tela de entrada,
**só nos builds de teste**: o APK de debug do Android (menos o "APK para a
cliente", `apk-cliente.yml`, que sai sem ela) e a configuração Debug do iOS. A versão das lojas não tem demonstração (decisão de 05/11/2026); nela, a
tela de entrada leva quem não tem conta ao formulário do site. A demonstração não
grava credencial no cofre e não sobe nada para servidor nenhum.

---

## Android — o caminho mais curto

Não precisa de computador com Android Studio. O fluxo de verificação monta um
APK a cada publicação na `main`, e ele fica disponível por 90 dias.

1. Abra a última execução verde em
   **[Actions → Verificação](https://github.com/lucaszaous-creator/saniflow/actions/workflows/verificacao.yml?query=branch%3Amain)**
2. Role até **Artifacts** e baixe **`bopra-android-debug`** nas execuções que incluem o rebranding. Execuções anteriores mantêm `saniflow-android-debug`.
3. Descompacte o `.zip` e passe o `app-debug.apk` para o celular
4. No celular, toque no arquivo e autorize **instalar de fonte desconhecida** —
   é a caixa que o Android mostra para qualquer aplicativo fora da Play Store
5. Abra o Bopra e toque em **Explorar a cozinha de exemplo**

Requisitos: **Android 8.0 ou mais novo** (`minSdk 26`). O identificador é
`br.com.bopra.debug`, então esta versão de teste convive no mesmo aparelho
com uma futura versão de loja, sem uma apagar a outra.

Para desinstalar: **Ajustes → Aplicativos → Bopra → Desinstalar**. Todo o
registro fica no aparelho e some junto.

### Compilando você mesmo

```bash
cd android
./gradlew installDebug        # com o celular conectado por USB e depuração ligada
./gradlew assembleDebug       # só gera o APK em app/build/outputs/apk/debug/
```

---

## iOS — exige um Mac

Não há como instalar no iPhone sem uma conta Apple Developer, que é uma
pendência declarada do projeto (exige número D-U-N-S e leva de uma a duas
semanas). No simulador, porém, funciona hoje:

```bash
brew install xcodegen
cd ios
xcodegen generate
open Bopra.xcodeproj
```

No Xcode, escolha um simulador de iPhone e aperte **⌘R**.

Duas coisas para saber antes:

- **O App Group não está provisionado** numa conta de desenvolvedor pessoal. O
  aplicativo trata isso e cai no banco privado: funciona inteiro, e só o widget
  passa a mostrar o último resumo publicado em vez do estado ao vivo.
- **Live Activity e Dynamic Island** aparecem no simulador de iPhone 14 Pro ou
  mais novo. No simulador não há Bluetooth, então a impressão térmica não pode
  ser testada ali. As imagens da Live Activity e da Live Update do Android para
  o site saem do disparo manual do CI: veja `docs/avisos-capturas.md`.

---

## O que a demonstração já traz

| O que | Detalhe |
|---|---|
| Unidades | Vila Nova, Restaurante Bom Prato, E.M. Aurora |
| Pessoas | Ana Paula Ribeiro (responsável técnica) e Equipe da cozinha |
| Lotes | Seis, um vencido ontem, um vencendo hoje, um amanhã e três no prazo |
| Documentos | Manual vigente, laudo de água vencendo em 21 dias, pragas em 4 meses |
| Ficha técnica | Purê de batata rústico, a mesma do site, com custo e rótulo |
| Visitas | Duas encerradas, com uma não conformidade reincidente entre elas |

---

## Roteiro de teste

Os itens abaixo cobrem o que o site comercial promete. Cada um diz **o que
esperar**, para a conferência não depender de memória.

### 1. Abertura e semáforo

- A tela inicial abre com **Vila Nova** e o selo de situação no cabeçalho
- Os quatro números batem com a lista de ações logo abaixo
- Em **Validades**, os seis lotes aparecem em ordem de urgência: o molho
  bechamel vencido em primeiro, com prazo `−1d` em vermelho

### 2. Bloqueio de lote vencido

- Abra o lote **Molho bechamel** (o vencido)
- **Reimprimir etiqueta deve ser recusado**, com o motivo escrito na tela
- **Dar baixa, consultar e registrar temperatura continuam liberados** — é a
  regra: vencido não circula, mas vencido se resolve

### 3. Etiquetagem

- **Nova etiqueta** → escolha um produto e uma conservação
- A validade calculada aparece **antes** de confirmar, com a regra que a
  originou
- O código do lote sai no formato `L-DDMM-NN`
- Sem impressora pareada, a etiqueta entra na fila e fica visível lá

### 4. Documentos e dossiê

- **Início → Documentos**
- O **laudo de potabilidade da água** aparece no topo, com `renovar em 21 dias`
  em âmbar — a faixa de documento é de 30 e 90 dias, não a de alimento
- **Gerar dossiê da unidade** conta os registros por seção e **declara as
  lacunas**: seções sem registro no período aparecem nomeadas

### 5. Comparativo entre visitas

- Aba **Visitas**
- No topo, o comparativo das duas encerradas, com a variação em pontos e a
  série de barras
- **Um item aparece como reincidente** — não conforme nas duas visitas. É o
  achado que a tela existe para produzir

### 6. Ficha técnica e folha de produção

- **Início → Fichas técnicas → Purê de batata rústico**
- Alterne entre **Ficha técnica** e **Folha de produção**: a folha sai **sem
  custo** e com **peso bruto**, e os pontos críticos ficam destacados
- Na informação nutricional, alterne **Vertical** e **Horizontal**
- Entrando como equipe da cozinha, o custo por porção não aparece

### 7. Cadastro de produto

- **Início → Produtos → novo**
- Nome com menos de três letras é recusado, com a mensagem dizendo o mínimo
- Prazo acima do teto (365 dias ou 720 horas) é recusado
- Produto salvo aparece na lista e já pode ser etiquetado

### 8. Equipe e permissões

- **Início → Equipe e carteira**
- A responsável técnica alcança a carteira inteira; a equipe da cozinha, três
  módulos e uma unidade
- Saia e entre como equipe da cozinha: as telas de custo e de cadastro somem

### 9. Nada estoura

Vale a pena conferir com o corpo de letra aumentado — **Ajustes → Tela → Tamanho
da fonte** no Android, **Ajustes → Tela → Tamanho do texto** no iOS:

- Nenhum nome de produto ou de módulo cortado no meio da palavra
- Nenhuma coluna numérica desalinhada da vizinha
- Nenhuma tela com rolagem horizontal

---

## O que **não** dá para testar ainda

Ser honesto sobre isto poupa tempo de quem testa:

- **Entrar com e-mail e senha reais.** `api.bopra.example` não está no ar. A
  validação da tela funciona; o que não existe é o outro lado.
- **Sincronização.** Tudo é gravado no aparelho e a fila de saída acumula, mas
  não há servidor para receber. A faixa de pendência aparece — e é o
  comportamento correto.
- **Impressão térmica de verdade.** Precisa de impressora Bluetooth pareada. Sem
  ela, a fila mostra o trabalho parado no ponto certo.
- **Login com e-mail e senha no portal.** `site/portal/` oferece uma prévia navegável para rever a área do cliente; ela não autentica pessoas, não guarda conta e só mantém as mudanças demonstrativas no navegador usado. Contas reais dependem da API de autenticação.
