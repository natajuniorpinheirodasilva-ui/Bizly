# Bizly — contexto do projeto

Atualizado em 03/12/2026. Resume as decisões tomadas até aqui, o estado do código e onde paramos.

- Requisitos completos (funcionais, regras de negócio, não funcionais, restrições):
  [Bizly — Requisitos do Produto](https://claude.ai/artifact/51wSdG644krroFyXh6E7sD)
- Tarefas: [bizly-api/TODO.md](../bizly-api/TODO.md)
- Decisões pendentes do dono: [REVISAR.md](REVISAR.md)
- Histórico curto do que mudou: [PROGRESSO.md](PROGRESSO.md)

## Onde paramos

**Beta com barbeiros (desde 03/12):** o dono vai mandar para alguns barbeiros testarem; ninguém paga agora. Teste de
14 dias (cota de 50 agendamentos pelo link no teste; foi 60 dias/300 no beta até 04/12), botão "Sugestão ou problema" (lido no admin) e primeiros passos
no painel. Agendamento pelo link avisa no sino do painel e por push no celular; o painel instala como app (PWA).
Cada agendamento tem o link do cliente (`/a/{token}`) para remarcar/cancelar, mandado nos "Lembretes de amanhã"
(toque abre o WhatsApp, sem API da Meta). Senha esquecida: o admin gera um link em `/admin` e manda por WhatsApp.
Para valer no ar, o dono precisa pôr `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` no Render e `NEXT_PUBLIC_SUPPORT_WHATSAPP`
na Vercel (`deploy/free/README.md`).
Resumo para quem chega agora: [README.md](../README.md).

**Próximo:** ouvir o beta. Depois: pagamento (gateway ainda não escolhido; montar trocável, começando pelo Asaas em
modo de teste, sem conta por enquanto; ao ligar, o teste volta a 14 dias), colocar numa VPS (`deploy/oracle/` serve para qualquer Ubuntu) e visual do painel no
estilo da landing. Senha por e-mail só com SMTP; lembrete automático (API da Meta) adiado a pedido do usuário.

Feito em 02–03/12: no ar grátis para demonstração com `deploy/free/` (Neon + Render + Vercel), área de admin com
2FA, página 404 própria (o /admin parece uma URL qualquer), link de agendamento só liga com horário, serviço e
profissional, e página pública de agendamento refeita em passos.

Antes disso (30/11–01/12): agendamento online com cota, configurações, PDFs, comissões, financeiro, equipe, agenda,
serviços, clientes, planos, idiomas, segurança (sessões, cookie HttpOnly, argon2id), landing e tema claro/escuro.

O que o cliente pediu (conversa com um barbeiro em 30/11): pagaria **R$ 80/mês** pela lista principal e **até R$ 150**
com lembrete no WhatsApp e link para o cliente marcar sozinho. Preços decididos em 01/12 (VPS de ~R$ 54/mês,
break-even com 2 clientes); validar com mais 3 ou 4 donos de negócio.

Paginação (referência para as próximas listas): offset com `?page=&limit=&q=`, `limit` padrão 20 e máximo 100,
resposta `pageResponse[T]` (`{"items", "total", "page", "limit"}`), busca com `searchPattern` (escapa `%` e `_`),
`count(*)` com o mesmo filtro na mesma transação, `ORDER BY ... , id DESC` para ordem estável.

## Produto

- **Nicho:** barbearias e salões com 1 a 10 profissionais (às vezes só o dono).
  Outros nichos (estética, pet, fretes) depois. Restaurante não: reserva por mesa é outro produto.
  O modelo de dados fica genérico: agendamento = tarefa com cliente, serviço, profissional e horário.
- **Quem usa:** dono e equipe. A página de agendamento para o cliente final entrou no escopo (plano de R$ 150), depois da agenda.
- **Escala:** precisa aguentar uma empresa com 100 profissionais e milhares de agendamentos por mês,
  com bons hábitos (paginação, índices, sem consulta por item, limites por plano), não com arquitetura especial.
- **Diferencial (hipótese):** custo de operação baixo (Go) + financeiro junto da agenda,
  "a agenda que mostra quanto você está ganhando". Validar conversando com pelo menos 5 donos de barbearia.
- **Mercados:** Brasil, União Europeia e América do Norte. Moedas BRL, USD, EUR e GBP.
- **Visual (01/12):** ação em petróleo `#0e6e73`, títulos em café `#2a1f1b`, fundo cinza quente `#f6f5f3`, amarelo
  marca-texto `#ffe45c` só para "horário marcado". Títulos em Schibsted Grotesk, texto em Geist. Fotos reais de
  barbearia/salão na landing (`public/landing/`, créditos em `CREDITS.md`). Nunca prova social inventada.

## Planos

- Cobrança **mensal**, preço **fixo por plano**; o plano define o máximo de profissionais. Nunca limitar clientes,
  serviços nem agendamentos feitos no painel (só os que chegam pelo link têm cota; ver "Agendamento online").
- **Solo** R$ 59,90 (1 profissional) · **Equipe** R$ 119,90 (até 10) · **Negócio** R$ 199,90 (sem limite).
  `plan_prices` aceita base + valor por profissional extra, mas hoje `per_staff_cents = 0`.
- Financeiro em todos os planos. Relatório e comissão por profissional a partir do Equipe. Várias unidades no Negócio (futuro).
- **Teste grátis de 14 dias** (cota de 50 agendamentos pelo link) no plano **Equipe** (o Negócio é para os grandes), sem cartão.
- Recursos com custo por uso (SMS, WhatsApp) entram como cota ou pacote extra, nunca ilimitados.
- Só BRL por enquanto: USD/EUR depois de abrir conta para receber em moeda estrangeira. A landing lê os preços da API.
- **Implementado** (migration `00002_plans.sql`): planos `SOLO`/`TEAM`/`BUSINESS`, preços por moeda em `plan_prices`
  (BRL preenchido pela `00010`), assinatura `TRIALING` de `trialDays` (60 no beta) no plano Team (Equipe) criada no register.
- Acesso: `ACTIVE` e teste em andamento = tudo; `PAST_DUE` = tudo por 7 dias após `current_period_end`;
  teste vencido e `CANCELED` = só leitura. Escrita bloqueada responde **402**, via `requireWriteAccess`
  (toda rota de escrita nova deve usar). Regra pura em `accessFor`, com teste.
- `subscriptions` não tem RLS (webhooks leem sem empresa): filtrar sempre por `company_id`.
  O usuário `bizly_app` só pode ler `plans` e `plan_prices`.

## Idiomas

- **Implementado.** `next-intl`, inglês e pt-BR, sem idioma na URL: o idioma vem do cookie `NEXT_LOCALE`
  (gravado no login com o idioma da conta, ou pelo seletor) e, sem cookie, do idioma do navegador.
- Textos em `bizly-frontend/messages/en.json` e `pt-BR.json`, **sempre com as mesmas chaves**.
- A API responde erros como `{"code": "client.email_taken", "detail": "..."}`. Todos ficam em `bizly-api/internal/httpapi/errors.go`;
  **nunca mudar um código existente**. O frontend traduz com `useApiError()` (`src/lib/apiError.ts`) e cai no `detail` se não conhecer o código.
- Idioma salvo em `users.locale`; seletor de idioma (`LocaleSwitcher`) no menu da conta e nas páginas de login/cadastro.

## Regras já decididas

- **Clientes:** nome obrigatório (1 a 120). Email e telefone opcionais, mas **ao menos um**.
  Email único por empresa, em minúsculas; vazio vira `NULL`.
- **Services:** serviço já usado em agendamento é **desativado** (`is_active = false`), não apagado.
  Duração de 5 a **480** minutos. Preço guardado em **centavos** (`price_cents`), convertido na entrada e na saída da API.
- **Permissões:** OWNER e ADMIN criam/editam serviços, configurações e financeiro; STAFF recebe 403.
  `requireAuth` confere **no banco**, a cada requisição, se a pessoa ainda é membro e lê o cargo atual (o token vale 7 dias
  e não serve para isso). `requireManager` só checa o cargo carregado. Ordem: `requireAuth(requireManager(requireWriteAccess(handler)))`.
- **Equipe:** remover alguém = `memberships.removed_at` (não apaga, para o histórico e a comissão). Consultas de membros
  ativos sempre com `removed_at IS NULL`. Uma conta pertence a uma barbearia só. Convite por link, token guardado como hash.
- **STAFF no frontend:** `useSession().isManager` esconde telas e valores; a regra de verdade é sempre da API.
- **Dinheiro sempre em centavos inteiros**, nunca `float`.
- **Financeiro:** faturamento = atendimentos **concluídos** (preço do agendamento, no dia em que acontecem, no fuso da
  empresa) + lançamentos de **entrada**; despesas = lançamentos de **despesa**; lucro = faturamento − despesas.
  Agendados/confirmados são "previsto", nunca faturamento. Regra única em `finance.go` (`sumMoney`, `handleAnalytics`).
  Lançamentos e agendamentos de meses futuros aparecem nos gráficos (até 12 meses à frente, marcados `future`),
  mas não entram no lucro do período: viram "programado".
- **Comissões:** percentual por profissional em `memberships.commission_bps` (pontos-base). Cada atendimento concluído
  guarda a sua em `appointments.commission_cents`, gravada por **trigger** no banco (não calcular no Go). Mudar o
  percentual não muda o passado, a não ser com `apply_from`. Comissões entram nas despesas (lucro já descontado).
  Só o dono altera percentuais. Relatório exige o recurso `staff_reports` do plano (`hasFeature`); dono/admin veem
  todos (aba "Comissões" do Financeiro), STAFF vê só a própria linha ("Meus ganhos"). Inclui o previsto.
- **Agendamento online:** todos os planos, com cota mensal de agendamentos online (teste 50 no total do teste, Solo 200, Equipe 1.000,
  Negócio sem limite/uso justo 5.000; `bookingquota.go`). Passou da cota: para, a não ser que o dono de um plano pago
  ative o pague pelo uso (0,15 na moeda da empresa por extra). Custo medido: ~3 ms e ~3 KB por agendamento.
  Rotas públicas sem token; a empresa vem do slug e tudo roda em `WithTenant`. A página dá
  404 sem motivo quando não pode existir. Horários calculados em `computeSlots` e **recalculados ao agendar**. Limite
  por IP (`rateLimiter` no `Server`) e campo-armadilha. Modelo e textos genéricos (qualquer negócio com horário).
- **Agenda:** STAFF vê e altera a agenda de todos, mas a tela pede confirmação ao mexer no atendimento de um colega.
- **Exportações (PDF):** o período é sempre escolhido pelo usuário e limitado pelo plano (Solo 31 dias/1.500 linhas/
  30 PDFs por dia, Equipe 93/4.000/60, Negócio 366/8.000/120; `exportLimitsByPlan`). O **teste grátis** tem os menores
  limites, qualquer que seja o plano: 31 dias/1.000 linhas/10 por dia (`trialExportLimits`) — a maioria dos cadastros
  fica no teste, então ele precisa custar pouco. Toda exportação nova: valida → `s.takeExportSlot` (fila: 2 por
  servidor, 1 por empresa, cota diária; 429 `export.busy`/`export.daily_limit`) → busca os dados. Custo medido:
  ~44 KB de memória por linha.

## Estado do código

**Backend (`bizly-api/`):** Go 1.27, `net/http`, PostgreSQL 17 embutido em desenvolvimento, migrations com goose,
RLS por empresa, usuário de banco `bizly_app` sem superpoderes.

As rotas estão todas em `internal/httpapi/router.go` (é a fonte de verdade; não mantenha lista aqui).

O backend Python foi removido. Para consultar uma regra antiga:
`git show python-backend-final:bizly-backend/app/api/appointments.py`

**Padrões do código** (seguir nos próximos recursos):
- Toda query de dados da empresa passa por `database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {...})`.
  Não precisa de `WHERE company_id`: o RLS filtra. Variável do resultado declarada **antes**, preenchida com `=` dentro.
- Nunca guardar estado de requisição em variável global (race condition entre goroutines).
- Entrada: struct `xxxInput` com métodos `normalize()` e `validate() error`; o update embute a struct de entrada.
- Erros do Postgres: `22P02` (UUID/enum inválido) → 404 ou 400; `23505` (único) → 400; `23503` (FK) → regra de negócio.
  `pgx.ErrNoRows` → 404. Tratar específicos **antes** do 500 genérico. `isNotFound(err)` cobre `ErrNoRows` e `22P02`.
- Erro criado **dentro** da transação: `return newHTTPError(status, errXxx)` (ou `&httpError{..., params}` para
  mensagens com valores); depois do `WithTenant`, `writeHTTPError(w, err)` escreve. Ver `appointments.go`.
- Datas/horas do usuário são do **fuso da empresa** (`loadCompanyPrefs` → `time.ParseInLocation`); o banco guarda UTC.
- Tabela com nomes diferentes do JSON (ex.: `duration_min`, `price_cents`): uma struct `xxxRow` com tags `db`
  e um método `response()` que converte (ex.: `centsToAmount`). Ver `services.go`.
- Respostas: `writeJSON` / `writeError(w, status, errXxx)`; o erro é um `apiError` declarado em `errors.go`
  (formato `{"code", "detail"}`). Erro novo = variável nova em `errors.go` + tradução nos dois `messages/*.json`.
  `validate()` devolve `apiError`, e o handler usa `asAPIError(err)`. Criar = 201, apagar = 204 sem corpo.
- Frontend: nenhum texto fixo na tela; tudo via `useTranslations`. Datas com o `locale` do `useLocale()`.
- Sempre tratar o `error` que uma função devolve.

**Frontend:** Next.js 16. Chama a API pelo próprio domínio: o rewrite `/api/*` (`next.config.ts`) leva para `API_URL`
(padrão `http://127.0.0.1:8080`, lido no build). A sessão é o cookie HttpOnly `bizly_session`, criado pela API.

## Ambiente e pegadinhas

- Primeira vez: `cp bizly-api/.env.example bizly-api/.env` e preencher as senhas do banco e o `JWT_SECRET`
  (mínimo 32 caracteres; gerar com `openssl rand -base64 48`).
- Rodar: `cd bizly-api && go run ./cmd/api`. O Postgres sobe junto.
- Porta 5433 presa depois de matar a API: `./.data/runtime/bin/pg_ctl.exe stop -D .data/pg -m fast`.
- Zerar o banco: apagar `bizly-api/.data/pg` (manter `cache` e `runtime`). Não há usuários reais.
- O banco embutido é criado em **UTF8** (`Encoding("UTF8")`). Um banco criado antes disso está em WIN1252 e quebra
  acentos: apagar `.data/pg` (nos dois PCs). A pasta de dados não pode ter acento no caminho.
- Testar com `curl` no Git Bash manda acentos fora do UTF-8 (vira `�`): para textos com acento, usar o frontend ou `node`.
- Depois de um `git pull` com dependência nova no frontend: `npm ci` em `bizly-frontend`.
- `next dev` bloqueia acesso de outros endereços (túnel, celular na rede): para isso usar `next start` (ver `deploy/local-tunnel`).
- Sem compilador C: nada de `-race`.
- Ao acrescentar textos em `messages/*.json`, **misture** no objeto existente (`o.x = {...o.x, novo}`): atribuir um
  objeto novo apaga as chaves que já existiam (aconteceu com `errors.staff.not_found`). Conferir chaves perdidas
  contra o `HEAD` antes de terminar. O mesmo vale para arquivo "novo": se o `git status` mostrar `M` num arquivo que
  você achou que estava criando (ex.: `slug_test.go`), ele já existia e foi sobrescrito.
- Teste de ponta a ponta batendo nos limites (login 10 por e-mail, agendamento 5 por IP...): subir a API de teste
  com `NO_RATE_LIMITS=true` (recusado em produção). Para testar os próprios limites, mande um IP diferente por
  "cliente" no `X-Forwarded-For` (a API confia nele vindo de 127.0.0.1).
- Remarcação (`appointments.rescheduled_from`) não conta na cota: toda contagem de `source = 'ONLINE'` precisa do
  `rescheduled_from IS NULL`.
- Profissional: horários próprios e folgas viram "ocupado" em `staffUnavailability` (o `computeSlots` não muda).
  Permissões da equipe (`permissions.go`): `requireClientExport` e `checkOwnSchedule`, sempre na API.
- Ligar o **Auto Save** do VS Code: várias vezes a mudança não estava salva.
- Pendências de segurança e desempenho estão no TODO.
- Python no Windows grava CRLF em modo texto: abrir sempre com `newline=''`. Os `.go` são LF (o `gofmt -l` acusa).
- `messages/*.json` têm CRLF e indentação de 2: editar via Python `json` (indent=2, `ensure_ascii=False`) e manter o CRLF,
  senão o arquivo inteiro aparece como alterado.
- `decodeJSON` recusa campos desconhecidos: objeto vindo do navegador (ex.: `PushSubscription.toJSON()` manda
  `expirationTime`) precisa de todos os campos na struct, senão 400 `invalid_body`.
- Ícones: usar os arquivos `src/app/icon.svg` e `src/app/apple-icon.png`. Pôr `icons` no `metadata` do layout
  substitui esses arquivos (o favicon sumiu assim).
- `tsc --noEmit` reclamando de `.next/dev/types/...` (TS6053) é resto de um `next dev` antigo: ignorar.
- Next 16: `notFound()` dentro de uma página gera HTML de erro sem CSS; rewrite no `proxy.ts` quebra com
  `next start -H 127.0.0.1`. Para rotas escondidas, use header no `proxy.ts` + rewrite com `has` no `next.config.ts`.

## Teste de ponta a ponta (sem mexer no `go run` do usuário)

- Segunda API: `HTTP_ADDR=127.0.0.1:8091 EMBEDDED_PG_PORT=5444 EMBEDDED_PG_DIR=tmp/<pasta>` (copiar `.data/cache`
  antes, para não baixar o Postgres de novo). Arquivos de teste em `bizly-api/tmp/`, apagar no fim.
- Front: `API_URL=http://127.0.0.1:8091 npx next build` (o destino do `/api` é fixado no build) e
  `API_URL=http://127.0.0.1:8091 npx next start -p 3001` (o `proxy.ts` lê o `API_URL` na hora: sem ele, o `/admin`
  pergunta à API da 8080 e dá 404). O admin é `/admin`, não `/admin-area`.
- Prints: Playwright do Python com `channel="msedge"` (não baixa navegador). No Edge headless puro, larguras abaixo de
  500 px saem cortadas; no Playwright 390 px funciona.
- No fim, derrubar 3001/8091/5444 e apagar `tmp/`. Nunca derrubar 8080/5433 sem perguntar. Matar a API com
  `taskkill /F` deixa o Postgres dela vivo na 5444: derrubar também.
- Push: o Edge aberto pelo Playwright recusa inscrição ("permission denied"). Abrir o Edge à mão com
  `--headless=new --remote-debugging-port=9333 --user-data-dir=<scratch>` e usar `connect_over_cdp`; aí a inscrição é
  real (`notify.windows.com`) e o push chega. A permissão dada pelo Playwright some ao desconectar.
