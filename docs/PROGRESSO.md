# Progresso

Registro do que foi feito pelo Claude a partir da tag `before-claude` (30/11/2026): o que mudou, como foi feito e como foi verificado.
Entradas mais recentes primeiro. O estado atual e as decisões ficam em [CONTEXTO.md](CONTEXTO.md); as tarefas, em [bizly-api/TODO.md](../bizly-api/TODO.md).

---

## 30/11/2026 — Planos, teste grátis e acesso por assinatura

Commit `9d61ead`.

**O que:** a estrutura dos planos passou a existir de verdade. Conta nova ganha 14 dias de teste; quando o teste vence ou o plano é cancelado, a empresa continua vendo os dados mas não consegue mais alterar nada.

**Como:**
- **Banco** (`bizly-api/db/migrations/00002_plans.sql`, migration nova; a `00001` não foi alterada):
  - `plans`: saíram `price_cents` e `max_appointments_month`; entraram `features` (lista de recursos) e `sort_order`.
    Cadastrados `SOLO` (1 profissional), `TEAM` (até 10, recurso `staff_reports`) e `BUSINESS` (ilimitado, `staff_reports` e `multi_location`).
  - Tabela nova `plan_prices` (plano + moeda + `base_cents` + `included_staff` + `per_staff_cents`).
    Fica vazia até os preços serem decididos.
  - Empresas que já existiam ganharam uma assinatura `TRIALING` de 14 dias.
  - O usuário de banco da API (`bizly_app`) só pode **ler** `plans` e `plan_prices` (`REVOKE INSERT, UPDATE, DELETE`).
- **API** (`bizly-api/internal/httpapi/subscription.go`):
  - `accessFor(status, trialEndsAt, periodEnd, now)`: função pura que decide o acesso.
    `ACTIVE` e teste em andamento = `full`; `PAST_DUE` = `full` até 7 dias depois de `current_period_end`; o resto = `read_only`.
  - `loadSubscription`: lê assinatura + plano + número de membros. A tabela `subscriptions` não tem RLS
    (webhooks de pagamento leem sem empresa definida), então a consulta filtra por `company_id` explicitamente.
  - `requireWriteAccess`: middleware que responde **402** quando o acesso não é `full`.
    Aplicado em `POST /clients`, `PUT /clients/{id}` e `DELETE /clients/{id}`, sempre dentro do `requireAuth`.
  - `GET /api/v1/plans?currency=BRL` (público, para a landing page) e `GET /api/v1/subscription` (logado).
    Dinheiro sai em reais/dólares (`centsToAmount`), guardado em centavos.
  - `handleRegister` (`auth.go`): cria a assinatura `TRIALING` no plano `BUSINESS`, na mesma transação da empresa e do usuário.
- **Frontend:** componente `SubscriptionBanner` no layout do painel: dias restantes de teste, aviso de pagamento atrasado ou aviso de só leitura.
  Os dias são calculados quando a resposta chega, não durante a renderização (regra de pureza do React).

**Decisões tomadas sem confirmação (revisar):** teste no plano Business (tudo liberado); carência de 7 dias para `PAST_DUE`; preços ainda vazios (API devolve `price: null`).

**Verificação:**
- Teste table-driven de `accessFor` (9 casos, incluindo teste vencido, carência e status desconhecido).
- `go vet` e `go test ./...` (inclusive o pacote `database`, que aplica as migrations num Postgres próprio).
- Ponta a ponta com o banco de desenvolvimento: migration aplicada; empresa antiga com assinatura criada;
  `INSERT` em `plans` pela API recusado pelo banco; `GET /plans` com 3 planos e `price: null`; moeda inválida = 400;
  conta nova = `TRIALING`, `access: full`; criar cliente = 201; após vencer o teste (alterado direto no banco),
  `access: read_only`, criar cliente = 402 e listar = 200; sem token = 401.
- Frontend: `tsc` e `eslint` sem erros nos arquivos alterados.

---

## 30/11/2026 — Documentação do novo fluxo de trabalho

Commit `6c43823`.

**O que:** o `CLAUDE.md` passou a dizer que o Claude escreve o código (antes: só guiar). O `docs/CONTEXTO.md` foi atualizado com "onde paramos".

**Como:** edição dos dois arquivos; memória do Claude atualizada com a mesma regra.

---

## 30/11/2026 — Teto de página e tamanho de email

Commit `3d8885d`.

**O que:** `?page=9223372036854775807` fazia o cálculo do `OFFSET` estourar e virar negativo, e a API respondia 500.
Emails com mais de 254 caracteres passavam na validação.

**Como:**
- `pagination.go`: constante `maxPage = 1_000_000`; páginas acima disso viram 1.000.000.
- `email.go`: `validEmail` recusa mais de 254 caracteres (limite da RFC). Essa linha já tinha sido escrita à mão; faltava teste.

**Verificação:** casos novos em `TestParsePagination` (1.000.000, 1.000.001 e o maior `int`) e em `TestValidEmail` (254 = válido, 255 = inválido). `go vet` e testes passando.

---

## 30/11/2026 — Tag `before-claude`

Tag anotada no commit `db110c5`, o último escrito à mão. Para ver o código desse ponto: `git checkout before-claude`.
