# Bizly — contexto do projeto

Atualizado em 30/11/2026. Resume as decisões tomadas até aqui, o estado do código e onde paramos.

- Requisitos completos (funcionais, regras de negócio, não funcionais, restrições):
  [Bizly — Requisitos do Produto](https://claude.ai/artifact/51wSdG644krroFyXh6E7sD)
- Tarefas: [bizly-api/TODO.md](../bizly-api/TODO.md)

## Onde paramos

**Paginação da lista de clientes, etapa 1.** Nada foi escrito ainda.

Decidido:
- Paginação por **offset** (`?page=1&limit=20`), com total. Cursor fica para listas enormes, se precisar.
- `page` padrão 1; `limit` padrão 20 e **máximo 100**. Valores inválidos são corrigidos, não recusados.
- A **busca vai para a API** (`?q=maria`, em nome e email). Hoje o frontend filtra a lista inteira na tela.
- Resposta passa a ser `{"items": [...], "total": 1234, "page": 1, "limit": 20}` em vez de uma lista solta.
  Isso quebra o frontend até ele ser ajustado: fazer backend e frontend em seguida.
- Ordem estável: `ORDER BY created_at DESC, id DESC` (o `id` desempata registros com a mesma data).

Etapas:
1. `internal/httpapi/pagination.go` com `parsePagination(r *http.Request) (page, limit int)`.
   Conceitos: `r.URL.Query().Get("page")` (sempre string, `""` se não veio) e `strconv.Atoi` (devolve número e erro).
   Bom candidato a teste table-driven.
2. Struct de resposta paginada reutilizável (oportunidade de aprender **generics**: `type page[T any] struct {...}`).
3. `handleListClients`: filtro `q`, `LIMIT`/`OFFSET` e um `count(*)` com o mesmo filtro, na mesma transação.
4. Frontend: paginação na tabela e busca chamando a API.

Ordem geral combinada: **paginação → planos (banco) → idiomas → services → appointments → resto do Python.**

## Produto

- **Nicho:** barbearias e salões com 1 a 10 profissionais (às vezes só o dono).
  Outros nichos (estética, pet, fretes) depois. Restaurante não: reserva por mesa é outro produto.
  O modelo de dados fica genérico: agendamento = tarefa com cliente, serviço, profissional e horário.
- **Quem usa:** dono e equipe. Página de agendamento para o cliente final fica para depois do MVP.
- **Escala:** precisa aguentar uma empresa com 100 profissionais e milhares de agendamentos por mês,
  com bons hábitos (paginação, índices, sem consulta por item, limites por plano), não com arquitetura especial.
- **Diferencial (hipótese):** custo de operação baixo (Go) + financeiro junto da agenda,
  "a agenda que mostra quanto você está ganhando". Validar conversando com pelo menos 5 donos de barbearia.
- **Mercados:** Brasil, União Europeia e América do Norte. Moedas BRL, USD, EUR e GBP.

## Planos

- Cobrança **mensal**, pelo **número de profissionais**. Nunca limitar clientes, serviços ou agendamentos.
- **Solo** (1 profissional) · **Equipe** (até 10; base + valor por profissional) · **Negócio** (10+; menor valor por cabeça).
- Financeiro em todos os planos. Relatório e comissão por profissional a partir do Equipe. Várias unidades no Negócio (futuro).
- **14 dias de teste grátis**, tudo liberado, sem cartão.
- Recursos com custo por uso (SMS, WhatsApp) entram como cota ou pacote extra, nunca ilimitados.
- Valores **não definidos** ainda. Os planos da landing page ($0/$49/$99) são de exemplo e serão trocados.
- Banco: preço por moeda numa tabela própria (plano + moeda + base + por profissional + profissionais incluídos);
  remover `max_appointments_month`; register cria a assinatura `TRIALING` com `trial_ends_at` em 14 dias.
  Tudo numa **migration nova** (não editar a `00001`).

## Idiomas

- Frontend com `next-intl`, começando por inglês e pt-BR; textos em um arquivo por idioma.
- A API manda um código estável junto com o `detail` (`"code": "client.email_taken"`); o frontend traduz pelo código.
- Idioma preferido salvo por usuário. Datas e dinheiro formatados pelo idioma de quem vê (`toLocaleDateString` etc.).

## Regras já decididas

- **Clientes:** nome obrigatório (1 a 120). Email e telefone opcionais, mas **ao menos um**.
  Email único por empresa, em minúsculas; vazio vira `NULL`.
- **Services:** serviço já usado em agendamento é **desativado** (`is_active = false`), não apagado.
  Duração de 5 a **480** minutos. Preço guardado em **centavos** (`price_cents`), convertido na entrada e na saída da API.
- **Permissões:** OWNER e ADMIN criam/editam serviços, configurações e financeiro; STAFF recebe 403.
- **Dinheiro sempre em centavos inteiros**, nunca `float`.

## Estado do código

**Backend (`bizly-api/`):** Go 1.27, `net/http`, PostgreSQL 17 embutido em desenvolvimento, migrations com goose,
RLS por empresa, usuário de banco `bizly_app` sem superpoderes.

| Rota | Status |
| --- | --- |
| `POST /api/v1/auth/register`, `POST /api/v1/auth/login` | feito (senha com argon2id) |
| `GET /api/v1/auth/me` | feito, mas o nome volta vazio |
| `GET/POST /api/v1/clients`, `PUT/DELETE /api/v1/clients/{id}` | feito (sem paginação) |
| services, appointments, settings, expenses/incomes, dashboard, analytics | a portar |

O backend Python foi removido. Para consultar uma regra antiga:
`git show python-backend-final:bizly-backend/app/api/appointments.py`

**Padrões do código** (seguir nos próximos recursos):
- Toda query de dados da empresa passa por `database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {...})`.
  Não precisa de `WHERE company_id`: o RLS filtra. Variável do resultado declarada **antes**, preenchida com `=` dentro.
- Nunca guardar estado de requisição em variável global (race condition entre goroutines).
- Entrada: struct `xxxInput` com métodos `normalize()` e `validate() error`; o update embute a struct de entrada.
- Erros do Postgres: `22P02` (UUID/enum inválido) → 404 ou 400; `23505` (único) → 400; `23503` (FK) → regra de negócio.
  `pgx.ErrNoRows` → 404. Tratar específicos **antes** do 500 genérico.
- Respostas: `writeJSON` / `writeError` (formato `{"detail": "..."}`); criar = 201, apagar = 204 sem corpo.
- Sempre tratar o `error` que uma função devolve.

**Frontend:** Next.js; aponta para a API Go via `NEXT_PUBLIC_API_URL=http://127.0.0.1:8080` no `.env.local`.

## Ambiente e pegadinhas

- Primeira vez: `cp bizly-api/.env.example bizly-api/.env` e preencher as senhas do banco e o `JWT_SECRET`
  (mínimo 32 caracteres; gerar com `openssl rand -base64 48`).
- Rodar: `cd bizly-api && go run ./cmd/api`. O Postgres sobe junto.
- Porta 5433 presa depois de matar a API: `./.data/runtime/bin/pg_ctl.exe stop -D .data/pg -m fast`.
- Zerar o banco: apagar `bizly-api/.data/pg` (manter `cache` e `runtime`). Não há usuários reais.
- O CORS só libera `http://localhost:3000`: abrir o frontend por `localhost`, não `127.0.0.1`.
- Sem compilador C: nada de `-race`.
- Ligar o **Auto Save** do VS Code: várias vezes a mudança não estava salva.
- Pendências futuras de segurança e desempenho estão no TODO (tokens no logout, cookie HttpOnly, parâmetros do argon2id).
