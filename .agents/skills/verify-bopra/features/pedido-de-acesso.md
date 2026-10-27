# Pedido de acesso

## Sub-features
- Form `#contact-form`: Nome, E-mail profissional, Empresa ou consultoria, Unidades, Plano de interesse, Mensagem.
- A plan link (`a[data-plan]`) preselects "Plano de interesse".
- No backend: a valid submit opens a prefilled `mailto:`.

## How to get to it (user POV)
`/#contato`, or any "Começar com <plano>" link.

## Driving it with e2e
`tests/landing.e2e.ts`. `getByRole('button', 'Solicitar acesso de avaliação')`, `getByRole('alert')`, `getByRole('textbox', 'Nome')`, `getByRole('combobox', 'Plano de interesse')`.

## Proof
Empty submit: alert "Informe seu nome." and focus on Nome. Bad e-mail: alert "Informe um e-mail válido para receber o acesso." and `aria-invalid="true"`.

## Charters
```
pedido-invalido|desktop|default|Try to submit the access request with missing or malformed fields and report any case it accepts or explains badly.
```

## Gotchas
A valid submit navigates to `mailto:`; the browser shows nothing to assert. Check the form's `is-sent` class with `browser.evaluate` if needed.
