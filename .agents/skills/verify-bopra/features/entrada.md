# Entrada no portal

## Sub-features
- Sign-in form (E-mail, Senha, "Entrar na minha conta"), "Esqueci minha senha". No demo entry: `?demo=1` shows this same form.
- Local only: "Preencher conta de teste local" fills the fictitious account.

## How to get to it (user POV)
`/portal/` or the landing's "Entrar".

## Driving it with e2e
`tests/portal.setup.e2e.ts` saves session `rt` with credential `rt` (fictitious local account, password from `BOPRA_LOCAL_PASSWORD` or the local default).

## Proof
After sign-in, `getByRole('navigation', 'Áreas do painel')` is visible and the URL is `/portal/#dashboard`.

## Charters
```
entrada-erros|desktop|default|Sign in with wrong passwords and empty fields and report any message that is unclear or leaks whether the account exists.
```

## Gotchas
Before sign-in the session probe `/v1/web/acesso/sessao` answers 401 in the console; that is expected.
