# TODO

Foco do produto: barbearias e salões com poucos funcionários (às vezes só o dono).
Quem usa: dono e equipe. Página de agendamento para o cliente final fica para depois.

## Prioridade

- [ ] **Paginação nas listas.** Hoje o `GET /clients` devolve todos os clientes de uma vez.
  Toda lista que cresce com o uso (clients, appointments, expenses, incomes) precisa de
  paginação e de um limite máximo por página. O frontend também precisa paginar/buscar.
- [ ] **Planos e assinatura** (ver seção "Planos").
- [ ] **Idiomas** (ver seção "Idiomas").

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

- [ ] Definir planos, limites e preços (cobrança mensal, por número de profissionais).
- [ ] Ajustar as tabelas `plans`/`subscriptions` numa migration nova.
- [ ] Register cria a assinatura em teste grátis (`TRIALING`, `trial_ends_at`).
- [ ] Aplicar os limites do plano na API (ex.: máximo de profissionais).
- [ ] O que cada status libera: `TRIALING`/`ACTIVE` tudo, `PAST_DUE` prazo de carência, `CANCELED` só leitura.
- [ ] Trocar os planos de exemplo da landing page pelos reais.
- [ ] Integração com o provedor de pagamento (Stripe / Asaas).

## Idiomas

- [ ] Frontend com suporte a vários idiomas, começando por inglês e português (pt-BR).
- [ ] A API devolve um código de erro estável junto com o `detail` (ex.: `"code": "client.email_taken"`),
  para o frontend traduzir a mensagem.
- [ ] Idioma preferido salvo por usuário.
- [ ] Datas, números e moedas formatados pelo idioma/país de quem está vendo.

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
