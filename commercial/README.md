# Comercial Saniflow

Filme de 30 segundos (1920 × 1080, 30 fps) criado em Remotion para apresentar o fluxo do Saniflow: painel, rotinas, check-ins, não conformidades e etiquetas. A trilha é original e pode ser recriada pelo script `generate-bed.cjs`.

## Editar e pré-visualizar

```bash
npm install
npm run dev
```

Abra a composição `SaniflowComercial` no Remotion Studio.

## Renderizar

```bash
node generate-bed.cjs
npx remotion render SaniflowComercial saniflow-comercial-30s.mp4
```

O filme é demonstrativo. As telas e os dados apresentados são ilustrações do produto em desenvolvimento.
