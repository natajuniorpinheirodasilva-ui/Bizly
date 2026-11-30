# TODO

Foco do produto: barbearias e salões com poucos funcionários (às vezes só o dono).
Quem usa: dono e equipe. Página de agendamento para o cliente final fica para depois.

## Prioridade

- [x] **Paginação nas listas.** Feita nos clients. As próximas listas (appointments, expenses, incomes)
  já nascem paginadas, usando `parsePagination`, `searchPattern` e `pageResponse[T]`.
- [ ] **Planos e assinatura** (ver seção "Planos"). Estrutura pronta; faltam preços, landing page e pagamento.
- [x] **Idiomas** (ver seção "Idiomas"). Estrutura pronta; páginas restantes são traduzidas quando forem portadas.

## Antes de colocar clientes reais

- [ ] **Invalidar tokens no logout e na troca de senha.**
  Hoje o logout só apaga o cookie no navegador; o JWT continua válido por até 7 dias.
  - Mínimo: coluna `token_version` em `users`, enviada no token e conferida no `requireAuth`.
    Incrementar no logout e na troca de senha derruba todas as sessões do usuário.
  - Ideal: token de acesso curto (15 min) + refresh token guardado no banco, apagado no logout.
- [ ] **Cookie `HttpOnly` criado pela API** em vez do `js-cookie` no frontend,
  para scripts da página não conseguirem ler o token (proteção contra XSS).
- [ ] **Parâmetros do argon2id.** Os `DefaultParams` usam 64 MB de RAM por login:
  50 logins simultâneos passam de 3 GB. Usar a recomendação da OWASP para servidores web
  (19 MiB de memória, 2 iterações, paralelismo 1) e medir o tempo de um login.

## Planos

- [x] Planos Solo (1 profissional), Team (até 10) e Business (ilimitado) na migration `00002_plans.sql`.
- [x] Preços por moeda na tabela `plan_prices` (base + profissionais incluídos + valor por profissional extra).
- [x] Register cria a assinatura em teste grátis de 14 dias, no plano Business (tudo liberado).
- [x] Acesso por status: `ACTIVE` e teste em andamento = tudo; `PAST_DUE` = tudo por mais 7 dias após o fim do período;
  teste vencido e `CANCELED` = só leitura. Escritas bloqueadas respondem **402**. Aplicado nas rotas de escrita dos clients.
- [x] `GET /api/v1/plans?currency=BRL` (público) e `GET /api/v1/subscription`. Aviso de teste/só leitura no painel.
- [ ] **Definir os preços** e inserir em `plan_prices` numa migration nova (hoje a tabela está vazia e a API devolve `price: null`).
- [ ] Toda rota de escrita nova usa `s.requireAuth(s.requireWriteAccess(...))`.
- [ ] Aplicar o limite de profissionais (`max_staff`) quando existir o convite de membros.
- [ ] Recursos do plano (`features`: `staff_reports`, `multi_location`) conferidos quando esses recursos existirem.
- [ ] Página de escolher plano e trocar de plano; link no aviso do painel.
- [ ] Trocar os planos de exemplo da landing page pelos reais (usar `GET /api/v1/plans`).
- [ ] Integração com o provedor de pagamento (Stripe / Asaas) e webhooks atualizando `subscriptions`.

## Idiomas

- [x] `next-intl` com inglês e pt-BR, sem idioma na URL (cookie `NEXT_LOCALE`, depois o idioma do navegador).
- [x] A API devolve `{"code", "detail"}`; erros centralizados em `errors.go`; o frontend traduz pelo código (`useApiError`).
- [x] Idioma salvo por usuário (`users.locale`), enviado no register, devolvido no login e no `/me`, trocado com `PATCH /api/v1/auth/me`.
- [x] Traduzidos: cabeçalho, menu lateral, aviso de assinatura, rodapé, login, cadastro, recuperação de senha e clientes.
- [ ] Traduzir as demais páginas **quando forem portadas**: painel inicial, agenda, configurações, relatórios e landing page.
- [ ] Datas e moedas pelo idioma: clientes usa `toLocaleDateString(locale)`; repetir nas próximas páginas
  (dinheiro com `Intl.NumberFormat(locale, { style: "currency", currency })`, moeda da empresa).
- [ ] Novos idiomas (alemão, francês): arquivo em `messages/`, `locales` em `src/i18n/config.ts`,
  `supportedLocales` em `locale.go` e o `CHECK` de `users.locale` (migration nova).

## Clients

- [ ] `GET /api/v1/clients/export/pdf`

## Services

- Decisões: serviço já usado em agendamentos é **desativado** (`is_active = false`), não apagado.
  Duração máxima de **480** minutos.

## Portar do Python

Referência: `git show python-backend-final:bizly-backend/app/api/<arquivo>.py`

- [ ] Services (`/services`)
- [ ] Appointments (`/appointments`), inclusive o PDF
- [ ] Settings (`/settings/company`, `/settings/hours`, `/settings/account`, `/settings/account/password`)
- [ ] Expenses e incomes (`/expenses`, `/incomes`)
- [ ] Dashboard (`/dashboard/stats`)
- [ ] Analytics (`/analytics`)
