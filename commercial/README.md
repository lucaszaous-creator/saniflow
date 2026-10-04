# Comercial Bopra

Composição demonstrativa de 30 segundos (1920 × 1080, 30 fps) criada em Remotion para apresentar a Bopra: painel, rotinas, check-ins, não conformidades e lotes. A trilha é original e pode ser recriada pelo script `generate-bed.cjs`.

A fonte usa `public/bopra-mark.png`. Vídeos e capturas exportados antes do rebranding continuam como evidência histórica; esta mudança não gera nem valida uma nova exportação. O nome interno `trilha-saniflow.wav` permanece por compatibilidade com a trilha existente.

## Editar e pré-visualizar

```bash
npm install
npm run dev
```

Abra a composição `BopraComercial` no Remotion Studio.

## Renderizar

```bash
node generate-bed.cjs
npx remotion render BopraComercial bopra-comercial-30s.mp4
```

O filme é demonstrativo. As telas e os dados apresentados são ilustrações do produto em desenvolvimento.
