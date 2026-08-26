# Saniflow

Gestão inteligente de segurança alimentar — plataforma para nutricionistas responsáveis
técnicas, consultorias e operações que respondem por serviços de alimentação.

O produto cobre etiquetagem de manipulados e congelados, controle de validades, checklists
de visita técnica, registro de temperaturas, fichas técnicas com custo, rotulagem nutricional
e o dossiê de conformidade que a vigilância sanitária solicita.

---

## Estrutura

```
saniflow/
├─ site/                    Site comercial (HTML estático, sem build)
│  ├─ index.html
│  ├─ styles.css
│  └─ app.js
├─ docs/
│  └─ arquitetura-e-custos.html    Plano técnico e financeiro
└─ README.md
```

Pastas previstas conforme o roadmap, ainda não criadas:

| Pasta | Conteúdo | Etapa |
|---|---|---|
| `painel/` | Painel web (Next.js) | 2 |
| `api/` | Backend, workers e filas | 2 |
| `app/` | Aplicativo Expo para iOS e Android | 3 |
| `infra/` | Docker Compose, scripts de backup, configuração da VPS | 2 |

---

## Rodando o site

Não há build nem dependências. Abra `site/index.html` no navegador.

Para servir por HTTP local (necessário se for testar algo que dependa de origem):

```bash
python -m http.server 8080 --directory site
```

Depois acesse `http://localhost:8080`.

### Publicação

O site é estático e vai para Cloudflare Pages, com o diretório de saída apontando para `site/`.
Não deve ser hospedado na VPS — ver a seção Hospedagem do documento de arquitetura.

---

## Estado atual

| Item | Estado |
|---|---|
| Site comercial | Pronto, pendente de conteúdo real |
| Plano de arquitetura | Pronto, v1 |
| Painel web | Não iniciado |
| Aplicativo | Não iniciado |
| Backend | Não iniciado |

### Pendências no site antes de publicar

Os itens abaixo são conteúdo de exemplo e precisam ser substituídos:

- **Preços** (`R$ 197` e `R$ 497`) — estimativas, não pesquisa de mercado
- **Depoimentos** — genéricos, sem nome; substituir por reais com autorização de uso
- **Telefone, e-mail e CNPJ** — fictícios
- **Formulário de contato** — valida mas não envia; o ponto de integração está comentado
  em `site/app.js`, na seção 12
- **Botões da App Store e Google Play** — inertes até os aplicativos existirem
- **Normas citadas** (RDC 216/2004, RDC 275/2002, CVS 5/2013, RDC 429/2020, IN 75/2020,
  RDC 26/2015) — precisam de validação por profissional habilitado antes de virarem
  promessa comercial

---

## Documentação

O plano de arquitetura em `docs/arquitetura-e-custos.html` cobre a escolha de stack,
hospedagem, custos em três fases, composição de time e vinte e três armadilhas conhecidas
do projeto. Abra o arquivo no navegador.

> **Documento interno.** Contém faixas salariais, estrutura de custo e ponto de equilíbrio.
> Se este repositório for tornado público, remova o arquivo antes.

---

## Convenções

- Sem framework no site: HTML, CSS e JavaScript direto, sem etapa de build
- CSS organizado por seção numerada, com tokens no `:root`
- Todo texto voltado ao usuário em português do Brasil
- Commits em português, no imperativo
