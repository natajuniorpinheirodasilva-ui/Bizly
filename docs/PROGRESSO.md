# Progresso

Registro do que foi feito pelo Claude a partir da tag `before-claude` (30/11/2026): o que mudou, como foi feito e como foi verificado.
Entradas mais recentes primeiro. O estado atual e as decisões ficam em [CONTEXTO.md](CONTEXTO.md); as tarefas, em [bizly-api/TODO.md](../bizly-api/TODO.md).

---

## 03/12/2026 — Página pública de agendamento refeita (passo a passo)

Commit `(pendente)`.

**O que** (o usuário achou a página de agendar ruim de usar e pediu algo no padrão de quem já é consolidado:
Booksy, Fresha, Calendly):
- **Passos:** serviço → profissional (pulado quando só uma pessoa atende) → dia e horário → seus dados. Cabeçalho
  com voltar, "Passo X de Y" e barra de progresso. Escolher serviço, profissional ou horário já avança.
- **Profissional:** cartões com iniciais e a opção "Sem preferência".
- **Dia e horário:** faixa da semana com setas; dias sem horário livre ficam riscados e desabilitados; "Hoje"
  marcado; abre no primeiro dia com vaga. Horários agrupados em Manhã, Tarde e Noite.
- **Seus dados:** nome, WhatsApp, e-mail (opcional), observação escondida atrás de um link, "Lembrar meus dados
  neste aparelho" (`localStorage`). Um botão só: "Confirmar agendamento · R$ 35,00".
- **Resumo:** no computador, cartão fixo à direita com "Alterar" em cada linha; no celular, um resumo curto sob o
  título. Uma barra fixa no rodapé foi tirada: no celular ela cobria o resumo (apontado pelo usuário).
- **Confirmação:** cartão com dia e horário em destaque, "Adicionar ao Google Agenda", "Falar com o estabelecimento
  no WhatsApp" e "Marcar outro horário". Se o horário foi tomado nesse meio-tempo (409), volta para a escolha de
  horário com a lista atualizada.
- Cabeçalho com endereço (abre no Google Maps) e telefone (`tel:`).
- **Configurações → Link:** o "Tudo certo" aparece ao abrir a aba e some depois de salvar; a lista do que falta
  aparece sempre que faltar algo (pedido do usuário).

**Como:**
- **API** (`booking.go`, `router.go`): `GET /api/v1/public/booking/{slug}/days?service_id=&staff_id=` devolve os dias
  da janela de agendamento que têm algum horário livre (reusa `loadDayAvailability`, pula dias fechados). A página
  pública passou a devolver `timeZone`, usado no link do Google Agenda.
- **Front:** `src/app/book/[slug]/page.tsx` reescrito; textos do namespace `booking` reescritos nos dois idiomas.

**Verificação:** `go vet`, `go test ./...`, `tsc`, `eslint`, `next build`; chaves iguais nos dois idiomas. Na API de
teste (8091), o Playwright fez o fluxo inteiro (serviço, profissional, horário, dados, confirmar) no celular (390 px,
tema claro) e no computador (1280 px, tema escuro), com print de cada passo; o agendamento foi criado.

**Para revisar:**
- Só Google Agenda (sem arquivo `.ics` para Apple/Outlook).
- No link do WhatsApp, números de 10–11 dígitos ganham o 55 na frente quando a moeda é BRL.
- Avançar sozinho ao escolher serviço, profissional e horário.

---

## 03/12/2026 — Link de agendamento: não deixa ligar (nem manter ligado) sem o mínimo

Commit `(pendente)`.

**O que** (o usuário ativou o link no deploy, e o cliente só via "Fale com o estabelecimento", sem nenhum aviso
para o dono; além disso dava para manter o link ligado sem ninguém que atendesse): a página pública precisa de
horário de funcionamento, de um serviço ativo e de um profissional que atende. Uma conta nova não tem horário nem
serviço.

**Como:**
- **API** (`bookingready.go`): `loadBookingGaps` mostra o que falta, e `ensureBookingReady` roda no fim da
  transação de cada mudança. Se o link está ligado e algo falta, a transação desfaz tudo.
  - **Ligar ou salvar o link** (`PUT /settings/booking`): erro 400 `booking.needs_hours`, `needs_service` ou
    `needs_staff`. Isso inclui desmarcar todos que atendem.
  - **Com o link ligado:** erro 409 `booking.keep_hours` (salvar horários sem nenhum dia), `keep_service`
    (desativar ou excluir o último serviço ativo) ou `keep_staff` (remover da equipe a última pessoa que atende).
    A mensagem diz para desligar o link antes.
  - `GET /settings/booking` devolve `hasServices`.
- **Tela** (`BookingTab.tsx`):
  - Lista "Seu link ainda não recebe agendamentos. Falta:", com atalhos para a aba de horários e para a tela de
    serviços. Com tudo certo, aparece "Tudo certo".
  - A caixa "Aceitar agendamentos online" fica bloqueada enquanto faltar algo, com a dica "Antes, resolva o que
    falta na lista acima".
  - As telas de serviços, horários e equipe já mostravam o erro da API traduzido.
- A página pública continua sem dizer o motivo ao cliente (de propósito).

**Verificação:** `go vet`, `go test ./...`, `tsc`, `eslint`, `next build`; chaves iguais nos dois idiomas, e todo
código de erro da API tem tradução. Testei de ponta a ponta numa API de teste (8091):

| Situação | Resposta |
|---|---|
| Ligar sem nada | `needs_hours` |
| Ligar só com horário | `needs_service` |
| Ligar sem profissional | `needs_staff` |
| Ligar com tudo | 200 |
| Ligado: desmarcar o último profissional | `needs_staff` |
| Ligado: salvar horários vazios | 409 `keep_hours` |
| Ligado: desativar o último serviço | 409 `keep_service` |
| Ligado: excluir o último serviço | 409 `keep_service` |
| Ligado, só o funcionário atende: remover o funcionário | 409 `keep_staff` |
| Ligado, o dono também atende: remover o funcionário | 204 |
| Desligado: as mesmas mudanças | permitidas |

Nas recusas, o estado ficou como estava. A tela não foi vista em print, porque precisaria de login no navegador
headless.

**Para revisar:** a conta nova poderia já vir com um horário padrão (seg–sex 9h–18h e sáb 9h–13h). Tiraria um
passo, mas é decisão de produto.

---

## 02/12/2026 — Página 404 do Bizly e /admin indistinguível de uma URL qualquer

Commit `26daa55`.

**O que** (pedido do usuário: trocar a 404 padrão do Next por uma com a cara do Bizly e usar a mesma no admin,
para a 404 falsa do admin ficar convincente):
- **Página 404** (`src/app/not-found.tsx` e `src/components/NotFoundView.tsx`): "Erro 404 · Esse horário não está
  na agenda", com um cartão de agenda em que o horário 04:04 está vazio. Tem um botão só, que muda conforme a
  sessão: logado, "Ir para o painel"; sem login, "Voltar ao início". Logado não faz sentido ir para o início,
  porque o `proxy.ts` manda para o painel. Funciona nos temas claro e escuro e no celular.
- **/admin igual a qualquer URL inexistente:** antes, a página de admin respondia 200 e mostrava um "404" próprio,
  montado no navegador. Agora:
  - A página mudou para a rota interna `src/app/admin-area`.
  - O `proxy.ts` pergunta à API se o visitante é admin. A resposta conta como "sim" se for 200, ou 401 com
    `admin.step_up_required`. Qualquer outro 401, como sessão falsa ou vencida, conta como "não".
  - O `proxy.ts` sempre escreve o cabeçalho `x-bizly-admin-page` (1 ou 0), então o cliente não consegue forjá-lo.
  - O `next.config.ts` só leva `/admin` até `/admin-area` quando esse cabeçalho é "1". Para os outros, `/admin`
    não é uma rota, e eles recebem a 404 genuína do Next.
  - Abrir `/admin-area` direto também dá 404, porque o layout confere o mesmo cabeçalho.
- **Textos do admin fora das páginas públicas** (`src/i18n/messages.ts`): o `NextIntlClientProvider` enviava todas
  as traduções para todas as páginas, inclusive "Entrou no admin" e os erros do admin. Isso entregava que a área
  existe. Agora o layout raiz tira `admin` e `errors.admin`, e só o layout do admin manda o conjunto completo.

**Decisões técnicas:**
- Tentei e descartei duas abordagens:
  - **`notFound()` dentro da página:** no Next 16 isso gera um HTML de emergência
    (`<html id="__next_error__">`, sem CSS), e a 404 é montada no navegador. Na tela fica igual, mas no
    código-fonte fica diferente da 404 normal.
  - **Rewrite no `proxy.ts`:** o caminho interno aparecia no HTML. Além disso, com `next start -H 127.0.0.1`
    (o kit da Oracle), o Next transforma esse rewrite numa chamada HTTP para `localhost` e quebra com erro 500.
    O rewrite do `next.config` não tem esse problema.

**Verificação:** `tsc`, `eslint`, `next build`; chaves iguais nos dois idiomas. Testei de ponta a ponta com uma API
de teste (8091, com `ADMIN_EMAILS`) e o `next start -H 127.0.0.1`:

| Visitante | `/admin` | `/admin-area` |
|---|---|---|
| Sem login | 404 | 404 |
| Cookie falso | 404 | 404 |
| Usuário comum | 404 | 404 |
| Cabeçalho forjado | 404 | 404 |
| Admin | **200**, mostra o pedido do código | 404 |
| Admin com `Host` de outro domínio (como atrás do Caddy) | 200 | — |

- O HTML do `/admin` para quem não é admin é idêntico ao de `/zzzzz`, trocando só o caminho.
- `/` e `/zzzzz` não contêm nenhum texto do admin.
- Prints no Edge headless: claro, escuro e 500 px.

**Para revisar:** os nomes do cartão (Lucas, Rafael, João) são exemplos fixos, como no cartão da landing.

---

## 02/12/2026 — Deploy grátis: URL do banco colada com sobra

Commit `c61ca3d`.

**O que:** no primeiro deploy no Render, a API caiu com `invalid OWNER_DATABASE_URL`. A causa provável é que a URL foi
colada do Neon com `psql '...'`, aspas ou espaços em volta.

**Como** (`config.go`): `cleanURL` tira espaços, quebras de linha e aspas em volta. O erro agora diz o que está errado
(não começa com `postgresql://`, URL malformada ou sem host) e nunca mostra a URL, que contém a senha. O README do
`deploy/free` avisa para escolher o formato "Connection string" no Neon.

**Verificação:** `go vet`, `go test ./...`. Teste novo: a URL limpa, a recusa do comando `psql` e de URL sem host, e o
erro sem a URL.

---

## 02/12/2026 — Área de administrador (com 2FA)

Ainda sem commit.

**O que** (pedido do usuário, com ênfase em segurança): `/admin` (sem link em lugar nenhum, `noindex`) com
números das assinaturas (receita mensal dos ativos em BRL, ativos, em teste, testes acabando/vencidos, empresas,
novas em 30 dias, atrasadas/canceladas), lista de empresas com busca (nome ou e-mail do dono), edição de plano,
status e datas com **motivo obrigatório**, atalho "Liberar Solo por 30 dias" e histórico de ações.

**Camadas de segurança** (`internal/httpapi/admin.go`), todas obrigatórias:
1. Login normal válido (sessão não revogada).
2. E-mail atual da conta (lido do banco, não do token) em `ADMIN_EMAILS`, variável só do servidor.
3. Código de 6 dígitos (TOTP RFC 6238, `internal/auth/totp.go`, só biblioteca padrão, testado com os vetores da
   RFC) abre um cookie `bizly_admin` de 30 min, assinado (HMAC-SHA256) e preso à sessão e ao e-mail:
   HttpOnly, SameSite=Strict, Path=/api/v1/admin. Código vale uma vez; 5 tentativas por admin e 20 por IP a cada
   15 min.
4. Pedidos de outro site recusados (`Sec-Fetch-Site`); alterações exigem o cabeçalho `X-Bizly-Admin`.
5. Tudo em `admin_audit` (migration 00011; a API só insere e lê, sem UPDATE/DELETE): 2FA certo e errado, e
   cada alteração com antes/depois/motivo/IP, na mesma transação da mudança.
Quem não passa de 1–2 (ou sem as variáveis configuradas) recebe **404**. O admin lê só empresas, donos e
assinaturas: clientes e agendamentos das empresas continuam atrás do RLS. `go run ./cmd/admin-totp` gera o segredo.

**Verificação:** `go vet`, `go test ./...` (inclui TOTP). Teste de ataque de ponta a ponta numa instância
isolada (28 checagens): visitante e funcionário recebem 404 (até com código válido), admin sem 2FA recebe 401,
código errado, código reutilizado, cookie roubado por outro usuário, cookie com validade adulterada, cookie em
outra sessão, pedido de outro site, PATCH sem cabeçalho/sem motivo/plano inválido/empresa inexistente, alteração
válida aplicada e auditada com antes/depois, 429 depois de 5 códigos, logout encerra o admin. Tela: `tsc`,
`eslint`, chaves iguais; não vista.

**Para revisar / configurar:** `ADMIN_EMAILS` e `ADMIN_TOTP_SECRET` no Render. O registro do último código
usado fica em memória (reiniciar a API libera reusar o código daquele mesmo minuto). A receita mensal soma só o
preço em BRL dos planos ativos.
---

## 02/12/2026 — Arrastar para fechar no celular

Ainda sem commit.

**O que:** `components/ui/useSheetDrag.tsx` (gancho + barrinha `SheetHandle`): nas janelas que sobem de baixo no
celular, arrastar a barrinha ou o título para baixo fecha como "Cancelar" (sem salvar); soltar antes volta. Fecha se
passar de 120 px ou se o gesto for rápido. Usado nos detalhes do agendamento e na janela de cliente. No celular o X
some (fecha arrastando ou em Cancelar); no computador continua.

**Verificação:** `tsc`, `eslint`. Gesto não testado num celular de verdade (o usuário testa).
---

## 02/12/2026 — Clientes: anotações, inativo com sentido e telefone repetido

Ainda sem commit.

**O que:**
- **Anotações do cliente** (coluna `customers.notes`, que existia mas nunca era usada): no cadastro e na edição,
  até 1.000 caracteres, aparecem embaixo do nome na lista e **nos detalhes do agendamento** (destacadas), para quem
  atende ver na hora. O agendamento passou a trazer `clientNotes`.
- **Inativo com sentido**: `GET /clients` tem `?status=active` (padrão) | `inactive` | `all`. A lista e o
  seletor de cliente da agenda mostram só os ativos; filtro "Ativos / Inativos / Todos" na tela. Cliente inativo que
  agenda pelo link volta a ficar ativo. A busca agora também procura no telefone.
- **Telefone repetido**: pode (família divide celular), mas pergunta antes: criar/editar com um telefone que outro
  cliente já tem (comparando só os dígitos) responde 409 `client.phone_exists` com o nome dele; a tela confirma e
  reenvia com `confirmDuplicatePhone`. E-mail repetido continua bloqueado.

**Verificação:** `go vet`, build; 13 checagens de ponta a ponta numa instância isolada (anotações, 409 com nome e
formato diferente do telefone, confirmação, limite de 1.000, filtros de status, busca por telefone, reativação pelo
agendamento online, `clientNotes` no agendamento). `tsc`, `eslint`, chaves iguais. Interface não vista.

**Para revisar:** no agendamento online, se dois clientes dividem o telefone, o agendamento vai para o mais antigo.
A confirmação de telefone repetido usa o `confirm` nativo do navegador.

**Depois, no mesmo dia:** a edição na linha da tabela virou a mesma janela de “Novo cliente” (no celular abre de
baixo), com status e as dicas “Aparece na agenda…” nas anotações e o efeito do inativo.
---

## 02/12/2026 — Paginação melhor e PDF em preto e cinza

Ainda sem commit.

**O que:**
- `components/ui/Pagination.tsx`: no computador, páginas numeradas com reticências (1 … 4 5 6 … 20); no celular,
  botões grandes Anterior/Próxima e um seletor nativo "Página X de Y" para pular para qualquer página. Volta ao topo
  da lista ao trocar de página. Usado em Clientes e nos lançamentos do Financeiro.
- PDF: os cinzas "azulados" do Tailwind (texto `#111827` etc.) viraram preto e cinzas neutros (R=G=B), para
  imprimir igual em impressora preto e branco. Por isso não foi criada a opção de cor (decisão para revisar).

**Verificação:** `tsc`, `eslint`; `go vet` e `go test` do pacote `httpapi`. Interface não vista (o usuário testa).
---

## 02/12/2026 — Agenda: atendimentos curtos e navegação de dias no celular

Ainda sem commit.

**O que** (usuário: um atendimento de 15 min ficava escondido embaixo do seguinte; trocar de dia no celular exigia
subir até o topo): a grade passou para 96 px por hora e o cartão tem a altura exata do horário (antes tinha altura
mínima e cobria o próximo); cartões curtos viram uma linha só. No celular, pílula "‹ Hoje ›" fixa embaixo, ao lado
do "+", para passar de dia com o polegar (tocar no meio volta para hoje). A pílula só aparece quando a faixa de dias do topo sai da tela (`IntersectionObserver`,
 sem ouvir a rolagem) e fica `inert` enquanto escondida.

**Verificação:** `tsc`, `eslint`, `next build`; prints com atendimentos de 15 min (10:15, 11:00, 13:15)
visíveis e separados, e a pílula no celular.
---

## 02/12/2026 — Detalhes do agendamento mais claros

Ainda sem commit.

**O que** (usuário achou a tela confusa): `AppointmentDetails` reorganizado: horário grande e o dia no topo com o
status; bloco do cliente com telefone (liga no celular) e e-mail clicáveis; serviço, duração e profissional com o
preço à direita; observações em destaque. Uma ação principal grande conforme o status (agendado → Confirmar,
confirmado → Concluir) e as outras pequenas; concluído/cancelado/falta mostram só "Reabrir" (antes "Marcar como
agendado"). Editar virou botão secundário.

**Verificação:** `tsc`, `eslint`, `next build`; prints no escuro (computador) e no celular.
---

## 02/12/2026 — Agenda refeita (computador e celular)

Ainda sem commit.

**O que** (pedido do usuário: a agenda ficava ilegível com muitos atendimentos, e horrível no celular):
- **Cada um começa na própria agenda**: quem está logado e é profissional vê só os seus atendimentos; "Todos" e
  outros profissionais ficam no seletor. A escolha não é salva (decisão para revisar).
- **Computador**: grade genérica (`CalendarView`) com colunas que podem ser dias (semana de um profissional) ou
  profissionais (dia da equipe, com coluna "Sem profissional" se houver). Cabeçalho e coluna de horas fixos, rolagem
  própria, abre perto do horário atual, cartões maiores com horário + cliente + serviço, o que passou fica apagado.
  Clicar num espaço já preenche o profissional da coluna.
- **Semana com "Todos"**: `WeekSummary`, um cartão por dia com atendimentos, valor previsto (só dono/admin) e
  ocupação (minutos marcados ÷ horário de funcionamento × profissionais); clicar abre o dia da equipe.
- **Celular**: `MobileAgenda`, sem grade: faixa da semana, chips de profissional, lista do dia com os buracos
  "Livre 13:00–14:00" (só com um profissional escolhido) que agendam com um toque, e botão "+" fixo. Os detalhes
  viram gaveta de baixo com botões grandes.
- Corrigido "0 agendamento" (no português o 0 cai na regra do singular).

**Verificação:** `tsc`, `eslint`, `next build`. Na barbearia de demonstração, logado como Carlos
(profissional): semana dele, resumo da equipe, dia da equipe com 32 atendimentos em 3 colunas, celular de 390 px
(sem rolagem horizontal), gaveta de detalhes.

**Para revisar:** a escolha de profissional não fica salva entre visitas; o "Livre" só aparece com um profissional.
---

## 02/12/2026 — Logo

Ainda sem commit.

**O que:** marca "Bizly" (`components/Logo.tsx`): o nome na fonte dos títulos, com um traço de marca-texto amarelo
por baixo que termina num check verde-petróleo ("horário marcado"), inspirado na ideia do sublinhado da Amazon sem
copiar a seta. Ícone (`src/app/icon.svg`, também em `public/brand/bizly-icon.svg`): "b" desenhado em traço sobre o
mesmo sublinhado com check, em quadrado tinta; vira o favicon pelo Next. Aplicada no cabeçalho da landing, nas telas
de conta e no menu lateral do painel.

**Verificação:** `tsc`, `eslint`, `next build`; prints claro e escuro (a primeira versão, com o amarelo atrás das
letras, ficava ilegível no escuro e foi trocada pelo sublinhado); o `<link rel="icon">` sai no HTML.

**Para revisar:** proposta inicial; o menu lateral do painel não foi visto em print.
---

## 02/12/2026 — Termos de uso e política de privacidade

Ainda sem commit.

**O que:** `/terms` e `/privacy` estavam vazias (o cadastro aponta para elas). Agora têm texto em pt-BR e en, em
`messages/*.json` (`legal.terms`, `legal.privacy`), renderizado por `components/legal/LegalPage.tsx`.
O contato vem da variável `SUPPORT_CONTACT` (servidor); sem ela aparece "o contato de suporte informado no site".
Papéis pela LGPD: o Bizly é controlador dos dados da conta e operador dos dados dos clientes de cada negócio.
Cookies listados: `bizly_session`, `NEXT_LOCALE`, `bizly_theme`.

**Verificação:** `tsc`, `eslint`, `next build`; as duas páginas renderizam com 9 e 10 seções.

**Para revisar:** não é texto de advogado. Compromissos assumidos no texto: aviso de 30 dias para mudar preço,
exclusão em até 30 dias, resposta a pedidos LGPD em até 15 dias, notificar a ANPD em incidente, exigir padrões
compatíveis com a LGPD dos provedores fora do Brasil. Configurar `SUPPORT_CONTACT` na Vercel.

---

## 01/12/2026 — Kit de deploy grátis: Neon + Render + Vercel

Commit `d614383`.

**O que** (a Oracle pediu CNPJ, então o usuário escolheu a opção sem servidor próprio): pasta `deploy/free/`, com o
passo a passo para pôr o banco no Neon, a API no Render e o site na Vercel. Também mudei a API para rodar nesses
serviços.

**Como:**
- **API** (`config.go`, `main.go`, `database.go`):
  - Com `OWNER_DATABASE_URL` e `DB_APP_PASSWORD` (sem `APP_DATABASE_URL`), a API monta a URL do `bizly_app` a partir da
    do dono e cria o usuário antes das migrações (`EnableAppUser` agora cria ou altera). No Neon, usuário criado por SQL
    não ganha o `neon_superuser` e fica sem BYPASSRLS.
  - `CheckAppRole`: a API não sobe se o usuário dela for superuser, tiver BYPASSRLS ou for dono de alguma tabela. Vale
    em todos os ambientes.
  - `PORT` (Render) vira `HTTP_ADDR=:PORT` quando `HTTP_ADDR` não vem.
  - `GET /livez`: responde sem consultar o banco. Serve para o health check do Render e para o ping que impede a API
    de dormir, sem acordar o Neon.
- **IP do cliente** (`sessions.go`): a Vercel repassa `/api/*` para o Render (`bizly-frontend/vercel.json`, `routes`
  com `transforms`) e acrescenta o cabeçalho `X-Origin-Secret`, que é igual ao `PROXY_SECRET` da API. Com o segredo
  certo, a API usa a primeira entrada do `X-Forwarded-For`: a Vercel sobrescreve esse cabeçalho com o IP do visitante,
  e o Render acrescenta o dele depois. Sem o segredo, a API ignora o cabeçalho. O caminho da VPS (loopback, última
  entrada) não mudou.
- **Infra:** `bizly-api/Dockerfile` (Go 1.27.4 → distroless static, sem cgo), `.dockerignore` (sem `.env` e `.data`) e
  `render.yaml` (Blueprint: free, região Virginia, que é a mesma do Neon us-east-1; o Render gera os segredos).
- **Landing:** a busca de preços tem timeout de 8 s, para a página não ficar presa enquanto a API do Render acorda.

**Verificação:** `go vet`, `go test ./...`. Os testes novos cobrem: a URL derivada; `PORT`; o `PROXY_SECRET` curto
recusado; o `clientIP` com segredo certo, errado e sem segredo; a criação do usuário antes das migrações; e
`CheckAppRole`, que aceita o `bizly_app` e recusa o dono. Também testei de ponta a ponta numa segunda instância
(8091/5444): `PORT=8091`, `/livez` e `/health` ok. O login com segredo gravou o IP do visitante; com segredo errado,
gravou a última entrada (comportamento antigo). `tsc` e `next build` ok.

**Não verificado (para revisar):**
- Não foi possível testar no Render, no Neon e na Vercel de verdade, porque precisa das contas.
- A ordem do `X-Forwarded-For` no Render segue a documentação da Vercel e relatos da comunidade do Render. O passo 5
  do README confere isso pela tabela `sessions`.
- Não foi possível testar se o `routes` do `vercel.json` convive bem com o Next 16 na Vercel. Se não funcionar, o
  rewrite do `next.config` continua levando `/api/*` (via `API_URL`), mas sem o segredo, e todos os visitantes
  passam a contar como um IP só nos limites.
- Decisões sem confirmação: região Virginia (o Render não tem região no Brasil) e Vercel só para demonstração (o plano
  Hobby proíbe uso comercial).

---

## 01/12/2026 — Landing com fotos e paleta nova

Commit `3e7a511`.

**O que** (pedido do usuário: "deixar a landing mais atrativa, colocar imagens, se basear nos concorrentes e mudar a
paleta se precisar"):
- **Pesquisa:** Booksy, Fresha, Trinks e AppBarber. Todos usam fotos de gente trabalhando, telas do produto, "sem risco"
  bem visível e prova social. Nenhum tem uma demonstração interativa como a nossa.
- **Paleta nova, no app inteiro** (`globals.css`, claro e escuro): sai o azul padrão `#2563eb`. Ação em petróleo `#0e6e73`
  (o azul-esverdeado do desinfetante de pentes da bancada), títulos e fundos escuros em café `#2a1f1b`, fundo cinza quente
  `#f6f5f3` (não creme), texto e bordas em tons quentes. O amarelo marca-texto continua só para "horário marcado".
  Descartado vermelho-vinho: no painel se confundiria com os botões de excluir. Cores de status (agendado, admin, teste)
  e de gráficos não mudaram.
- **Fotos** (Unsplash, licença gratuita, sem Unsplash+): `public/landing/` com créditos em `CREDITS.md`, recortadas e
  comprimidas (60 a 230 KB) com `next/image`.
- **Página** (`src/app/page.tsx`): topo com a foto de um barbeiro e um cartão "13:00 · Novo horário · Lucas marcou pelo seu
  link" (amarelo); lista "sem risco" (14 dias grátis, sem cartão, cancele quando quiser, preço fixo em reais); a
  demonstração interativa virou a seção "Teste como se fosse o seu cliente"; "Feito para quem trabalha com hora marcada"
  com 3 fotos (barbearias, salões, esmalterias) e o resto dos negócios em texto; chamada final sobre a foto do interior.
- Sombras fixas em azul (`AuthShell`, landing) passaram a usar a cor da marca.
- Sem prova social: não há depoimentos nem números reais, e inventar seria enganoso.

**Verificação:** `tsc`, `eslint`, `next build`; chaves iguais nos dois idiomas. Prints no Edge headless: desktop escuro e
claro (página inteira) e 500 px. Corrigidos no caminho: texto do cartão cortado, item da lista quebrando e o título final
com "dias." sozinho na linha.

**Para revisar:**
- A paleta mudou também no painel (botões, links, fundo): não conferi o painel em print, só a landing.
- Os prints de `docs/screenshots/` e do README mostram a paleta antiga.
- Nomes e horário do cartão do topo são exemplos fixos.

---

## 01/12/2026 — README novo para apresentar o projeto

Ainda sem commit.

**O que** (pedido do usuário: documentação para enviar a um possível parceiro): `README.md` reescrito em português,
para quem não conhece o projeto: para quem é, o que já funciona, planos e preços, custo de operação, como é feito
(stack, segurança, testes), o que falta para cobrar e como rodar. O antigo estava desatualizado (bcrypt, token em
js-cookie, metade dos recursos, prints de uma versão antiga).

**Como:** prints novos em `docs/screenshots/` (landing, agenda, financeiro, agendamento no celular), tirados numa
instância isolada com uma barbearia de demonstração ("Barbearia Navalha", 3 profissionais, 40 clientes, ~1.800
agendamentos, criada pelos scripts de seed pela API). Os prints antigos de `bizly-frontend/public/` foram removidos.
`CONTEXTO.md`: atualizadas as partes que estavam velhas (preços "não definidos", planos de exemplo, CORS,
`NEXT_PUBLIC_API_URL`, pendências de segurança já feitas, rotas de logout).

**Verificação:** conferi no código as afirmações do README (notas do cliente, escolha de profissional no link,
bloqueio de horário por profissional, limites e cotas, 52 testes na API).

**Para revisar:** o print do painel ficou de fora (no dia 1º o "lucro do mês" aparece negativo, com as despesas do
mês já lançadas). O README cita a conversa com um barbeiro e o estudo de custos; ajuste se não quiser expor isso.

---

## 01/12/2026 — Demo pela internet a partir do PC (Cloudflare Tunnel)

Ainda sem commit.

**O que:** a Oracle exige CNPJ para criar conta (informado pelo usuário). Para apresentar o MVP de graça:
`deploy/local-tunnel/start-demo.ps1` sobe a API (`go run`, Postgres embutido do `.env`), compila o frontend e
sobe com `next start` na porta 3100 (o `next dev` bloqueia acesso de outros endereços e fica livre na 3000) e abre
um quick tunnel da Cloudflare (`cloudflared`, instalado pelo winget se faltar). README em pt-BR na mesma pasta.
O kit da Oracle continua valendo para qualquer Ubuntu (VPS paga ou quando houver CNPJ).

**Verificação:** rodei o script aqui com `-NoTunnel`: subiu a API e o site na 3100; pela 3100 a landing mostra
R$ 59,90 / 119,90 / 199,90, cadastro, login (cookie), `/auth/me` e `/dashboard` responderam 200. **O túnel em si
não foi testado** (não instalei o `cloudflared` neste PC).

**Para revisar:** o teste criou uma empresa "Demo" (`demo...@test.dev`) no banco local deste PC.

---

## 01/12/2026 — Deploy grátis na Oracle Cloud

Ainda sem commit.

**O que** (usuário escolheu a Oracle Always Free para apresentar o MVP): pasta `deploy/oracle/` com passo a passo
(README em pt-BR) e scripts. Uma máquina ARM só: Caddy (HTTPS automático) → Next `:3000` → API `:8080` →
Postgres 17 (do apt, não o embutido, que a API já proíbe em produção). Só o Caddy fica exposto.

**Como:**
- `setup.sh` (root, idempotente): instala Postgres 17 (PGDG), Caddy, Node 24, Go 1.27.4; gera senhas e
  `JWT_SECRET` em `/etc/bizly/api.env` (chmod 600, mantidos se já existirem); cria `bizly_owner` (dono das
  tabelas, sem superusuário) e `bizly_app` (`NOBYPASSRLS`), o banco e o `btree_gist`; compila; instala os serviços
  systemd; abre 80/443 no iptables da imagem da Oracle.
- `build.sh` compila como o usuário `bizly`; `update.sh` faz backup, `git pull`, recompila e reinicia.
- Backup diário (`pg_dump`, 14 dias) por timer do systemd.
- O Caddy sobrescreve `X-Forwarded-For` com o IP real (resolve o achado da entrada de segurança).
- `.gitattributes`: `deploy/**` sempre com LF.

**Verificação:** `bash -n` nos scripts. Simulei o banco de produção num Postgres 17 descartável: os mesmos papéis
do `setup.sh`, migrations rodando como `bizly_owner` sem superusuário (passou), `bizly_app` lê `plan_prices`
(3 linhas), sem bypass de RLS, sem criar tabela e sem escrever em `plan_prices`. **O `setup.sh` inteiro não foi
rodado num Ubuntu de verdade**: o primeiro uso é na máquina da Oracle.

**Para revisar:** os backups ficam na mesma máquina (o README ensina a baixar).

---

## 01/12/2026 — Tema claro/escuro, hover e landing mais viva

Ainda sem commit.

**O que** (pedido do usuário: "faltando hover, maior criatividade, design e um botão de alterar os temas"):
- **Botão de tema** em todos os cabeçalhos (landing, telas de conta, painel): alterna sistema → claro → escuro.
  A escolha fica em `<html data-theme>` e no cookie `bizly_theme`; o layout lê o cookie e já renderiza o tema
  certo (sem piscar). Sem escolha, segue o aparelho. O `dark:` do Tailwind segue a mesma regra (`@custom-variant`).
- **Vitrine de recursos** (`components/landing/FeatureShowcase.tsx`): passar o mouse, focar ou tocar num recurso
  mostra uma miniatura da tela (agenda com 3 profissionais, página de agendamento, busca de clientes, serviços,
  caixa com gráfico, comissões, equipe com papéis, PDF). No celular a miniatura abre embaixo do item.
- **Faixa "Feito para quem trabalha com hora marcada"** com 14 tipos de negócio; o marca-texto passa na palavra
  quando o mouse está em cima.
- **Hover** em botões (sobem 2 px com sombra, só se o sistema não pedir menos movimento), links do menu e rodapé
  (sublinhado), linhas da tabela de planos, perguntas, números de "Como começar" e o botão final (vira marca-texto).

**Verificação:** `tsc`, `eslint` sem erros, `next build`, 928 chaves iguais nos dois idiomas. Testado no Edge
controlado por CDP (script no scratchpad): clique na demo do hero, hover na faixa e em 6 itens da vitrine, o botão
de tema passando por sistema → claro → escuro → sistema (atributo e cookie conferidos), celular de 390 px sem
rolagem horizontal, e o servidor renderizando `data-theme="dark"` com o cookie e ignorando valor inválido.
Corrigidos no caminho: barras do gráfico de caixa sem altura e números espaçados na fonte dos títulos.

**Para revisar:** os números e nomes das miniaturas são exemplos fixos (não vêm de conta nenhuma).

---

## 01/12/2026 — Preços em BRL, landing nova e telas de conta

Ainda sem commit.

**O que** (pedido do usuário: preços aprovados; "refaz o visual no geral"):
- **Preços** (migration `00010_plan_prices_brl.sql`): Solo R$ 59,90, Equipe R$ 119,90, Negócio R$ 199,90, fixos
  (`per_staff_cents = 0`). Só BRL: USD/EUR depois de abrir conta lá fora. Sem WhatsApp na oferta (não existe ainda).
- **Landing nova** (`src/app/page.tsx`, traduzida em pt-BR e en). Hero com demonstração: o visitante toca num
  horário no celular do cliente e ele aparece marcado na agenda do dono (`components/landing/HeroDemo.tsx`),
  com três exemplos de negócio (barbearia, estética, consultório). Depois: recursos, como começar (1-2-3), tabela de
  planos (preços vindos de `GET /plans`, com cache de 1 hora), perguntas e chamada final.
- **Visual:** fonte Schibsted Grotesk nos títulos, cor "tinta" `#0f2f5f` e um amarelo marca-texto usado só no
  horário marcado da demo. A única animação é o traço do marca-texto, que só acontece quando a pessoa clica e
  respeita "reduzir movimento". Funciona no modo escuro.
- **Telas de conta** (entrar, cadastro, senha, convite) com o layout comum `AuthShell`. O cadastro já entra direto
  no painel (faz o login em seguida). `/passwordreset` agora diz que a recuperação ainda não existe, em vez de um
  formulário que não fazia nada. Rodapé com termos, privacidade e idioma. `Navbar.tsx` antigo removido.

**Verificação:** `go vet`, `go test ./...` (migration sobe e desce), `tsc`, `eslint` sem erros, `next build`,
888 chaves iguais nos dois idiomas. Numa instância de teste: `GET /plans?currency=BRL` devolve os três preços e a
landing mostra R$ 59,90 / R$ 119,90 / R$ 199,90. Prints no Edge headless: desktop claro e escuro, 520 px e login.
**Não testei o clique da demo num navegador de verdade**, nem larguras abaixo de 500 px (o Edge headless não deixa).

**Para revisar:**
- Textos da landing e perguntas, principalmente "nada é apagado; a conta fica só para consulta" e "sem cartão".
- "Lembrar de mim" agora vem marcado por padrão.
- Termos e privacidade estão vazios, e falta um contato de suporte (anotado no TODO).
- O painel ainda tem o visual antigo (próxima rodada).

---

## 01/12/2026 — Segurança: sessões, cookie HttpOnly, limite de tentativas e argon2id

Ainda sem commit.

**O que** (itens de "Antes de colocar clientes reais" do TODO, aprovados pelo usuário):
- **Sessões revogáveis:** tabela `sessions` (migration `00009_sessions.sql`); o token leva o id da sessão (`jti`)
  e o `requireAuth` confere sessão e vínculo com a empresa numa consulta só. Logout encerra só este aparelho;
  `POST /auth/logout-others` e a troca de senha encerram os outros. Botão "Sair de todos os outros aparelhos" em
  Configurações → Minha conta.
- **Cookie `bizly_session` HttpOnly** criado pela API (SameSite=Lax, Secure com `APP_ENV=production`).
  "Lembrar de mim" desligado = cookie de sessão do navegador. O frontend não guarda mais o token: chama `/api/*`
  no próprio domínio e o Next repassa para a API (`rewrites` em `next.config.ts`, variável `API_URL`).
  `Authorization: Bearer` continua aceito (scripts).
- **Limite de tentativas** (em memória): login 10 por e-mail e 30 por IP a cada 15 min; cadastro 10 por IP por hora.
  Resposta 429 `auth.too_many_attempts` com `Retry-After`.
- **argon2id da OWASP** (19 MiB, 2 iterações, paralelismo 1). Benchmark: 27 ms e 19 MB por login (antes 14 ms e
  64 MB; 50 logins simultâneos caem de ~3,2 GB para ~1 GB). Hash antigo é refeito no próximo login (`NeedsRehash`).

**Como:** API em `internal/httpapi/sessions.go` (novo: `startSession`, `requestToken`, logout, `clientIP`
movido de `booking.go`), `middleware.go`, `auth.go`, `team.go` (aceitar convite abre sessão),
`settings_edit.go`, `auth/token.go` e `auth/password.go`. Frontend: `lib/api.ts`, `proxy.ts`, login, convite,
`Header`, `Navbar` (logado = `GET /auth/me` responde 200), `LocaleSwitcher`, `AccountTab`.

**Verificação:** `go vet`, `go test ./...` (inclui `TestClientIP`, `TestRequestToken`, `TestNeedsRehash`),
`tsc`, `eslint` (só os 2 erros antigos da landing `page.tsx`), `next build`, chaves iguais nos dois idiomas.
Script de ponta a ponta (21 checagens) numa instância de teste, **direto na API e passando pelo Next**: cookie
HttpOnly com/sem Max-Age, cookie antigo recusado depois do logout, logout-others encerra 1 sessão, troca de senha
derruba os outros aparelhos e mantém o atual, 429 por e-mail (também com a senha certa). **Não vi no navegador.**
O rehash no login só tem teste unitário.

**Achado:** pelo Next, um `X-Forwarded-For` forjado chegou à API (gravou 9.9.9.9): o Next só preenche o cabeçalho
quando ele não vem. Em produção, o proxy na frente do Next tem que sobrescrevê-lo (anotado no TODO de deploy).

**Para revisar:**
- ⚠️ **Todo mundo precisa entrar de novo** depois desta versão (tokens antigos não têm sessão).
- Números do limite (10 por e-mail, 30 por IP / 15 min; 10 cadastros por IP / hora) e o tempo de bloqueio.
- Sessão dura 7 dias mesmo com uso (sem renovação automática).

---

## 01/12/2026 — Configurações: aba "Plano e uso", pague pelo uso visível e idioma

Commits `12fd006` (API) e `0ed196e` (frontend), junto com a entrada abaixo.

**O que** (pedido do usuário: o pague pelo uso tinha que dar para ativar nas configurações, e "tem mais coisa para
trazer para lá"): a opção já existia na aba "Agendamento online", mas **sumia no teste grátis** — o caso da conta do
usuário. Agora:
- **Aba nova "Plano e uso"** (dono/admin): plano e status (com os dias de teste que faltam), profissionais usados /
  máximo, agendamentos online do mês com o pague pelo uso, e PDFs (período e linhas por PDF, quantos hoje / por dia).
- O interruptor do pague pelo uso (`OverageToggle.tsx`, usado nas duas abas) aparece **sempre**; no teste grátis fica
  desligado com o motivo ("disponível nos planos pagos...").
- "Minha conta" ganhou o **idioma** (o mesmo seletor do cabeçalho, que salva na conta).
- API: `GET /subscription` manda `exports_today` (PDFs iniciados hoje, a mesma contagem da cota diária). A aba
  trata a falta dele como 0 (com a API antiga a barra mostrava "NaN%", visto pelo usuário).
- Menu lateral: "Configurações" ficou separado, no fim do painel (pedido do usuário).

**Verificação:** `go vet`, `go test ./...`, `tsc`, `eslint` (corrigido um `Date.now()` durante a renderização),
`next build`; 766 chaves iguais nos dois idiomas. Numa segunda instância: `exports_today` vai de 0 a 1 com um PDF
válido e não conta um pedido inválido; ligar o pague pelo uso no teste grátis → 400 `booking.overage_trial`.
**Não vi no navegador.**

---

## 01/12/2026 — Agendamento online para todos os planos: cota mensal e "pague pelo uso"

Commits `12fd006` (API) e `0ed196e` (frontend).

**Medição (antes de decidir):**
- `BenchmarkComputeSlots` (`booking_bench_test.go`), dia cheio, intervalo de 15 min: 1 profissional = 6 µs;
  10 = 36 µs; 50 = 144 µs; **100 = 0,3 ms e 55 KB**.
- Ponta a ponta com dados realistas (3 profissionais, ~1.800 atendimentos): página 1,5 ms (1,3 KB), horários 1,6 ms
  (0,1 KB), **agendar 2,8 ms** (0,2 KB). Um cliente fazendo o caminho inteiro gasta ~10 ms e ~3 KB.
- Conclusão: o custo de servidor do agendamento online é desprezível (um PDF de 1.000 linhas custa 32 ms e 51 MB).
  A cota é **decisão de produto**; abuso fica com o limite por IP e o campo-armadilha; o custo real virá do WhatsApp.

**Decisões do usuário:**
- O link vale para **todos os planos**, com cota mensal de agendamentos online: **teste grátis 50, Solo 200,
  Equipe 1.000, Negócio sem limite** (5.000 só como "uso justo" contra abuso).
- Ao bater a cota: o dono escolhe ativar o **"pague pelo uso"**; se recusar, o link para de aceitar. O extra custa
  **0,15 na moeda da empresa** (R$, US$, € ou £, sem conversão).
- No teste grátis (sem cartão) não há pague pelo uso: ao bater os 50, o link para e o dono é convidado a assinar.

**Como:**
- `00008_booking_quota.sql`: `companies.booking_overage_enabled`; o recurso `online_booking` sai dos planos (todos
  têm); índice parcial para contar os agendamentos online do mês.
- `internal/httpapi/bookingquota.go`: `bookingQuotaByPlan`, `trialBookingQuota`, `bookingOverageCents = 15`;
  `newBookingUsage` (regra pura: aceita se abaixo da cota ou com pague pelo uso num plano pago) e `loadBookingUsage`
  (conta os agendamentos `source = 'ONLINE'` criados no mês, no fuso da empresa — cancelados contam, agendamentos da
  equipe não). `checkBookingQuota` roda nos horários e **na mesma transação do agendamento**. `PUT
  /settings/booking/overage` liga/desliga (teste grátis → 400 `booking.overage_trial`).
- `GET /settings/booking` passou a mandar `usage` (usado, cota, extras e custo do mês, moeda, se está aceitando); a
  página pública manda `accepting` e mostra "indisponível, fale com o estabelecimento" sem deixar o cliente começar.
- Frontend: `BookingQuotaBanner` no painel (dono/admin): a partir de 80% avisa; a 100% pergunta "Ativar o pague pelo
  uso (R$ 0,15 cada)?" com botão (ou convida a assinar, no teste); com extras, mostra o valor do mês. "Agora não"
  esconde até o mês seguinte. Na aba "Agendamento online", barra de uso, a opção de pague pelo uso e o extra do mês.

**Decisões tomadas sem confirmação (revisar):** a cota é por **mês do calendário** também no teste grátis (um teste
que atravessa a virada do mês pode chegar a 100); agendamentos online cancelados contam na cota; a cobrança dos
extras fica registrada (contagem do mês) e entra na fatura quando o pagamento for integrado.

**Verificação:** `TestBookingQuotaFor`, `TestNewBookingUsage` (abaixo, na cota, extras × 0,15 em EUR, teste grátis não
usa pague pelo uso); `go vet`, `go test ./...` (com a migration nova), `tsc`, `eslint`, `next build`; 739 chaves e 102
códigos de erro traduzidos. Ponta a ponta, **19 cenários de cota** (49 usados ainda aceita, o 50º passa, a 50 para —
página, horários e agendamento —, teste grátis não liga o pague pelo uso, agendamento da equipe não conta, Solo libera
até 200, a 200 para, o dono ativa e o 201º passa com 1 extra = 0,15, trocar a moeda para EUR mantém 0,15 sem converter,
desligar volta a parar, Negócio sem limite, Solo pode ligar o link) + os **24** do agendamento online atualizados.

---

## 01/12/2026 — Agendamento online (link para o cliente final)

Commits `87d96b9` (API) e `465a434` (frontend).

**O que:** o negócio liga o agendamento online em Configurações → "Agendamento online" e compartilha um link
(`/book/{slug}`, com botão de copiar e de WhatsApp). O cliente, sem login, escolhe o serviço, o profissional (ou
"sem preferência"), o dia e um horário livre, informa nome e telefone ou email e recebe a confirmação. O atendimento
cai na agenda como "agendado". Textos e modelo de dados **genéricos** (serviço, profissional, horário): serve para
salão, estética, pet, consultório, oficina — não só barbearia.

**Como:**
- **Banco** (`00007_online_booking.sql`): em `companies`, `booking_enabled`, `booking_lead_min` (antecedência mínima,
  0 a 7 dias), `booking_max_days` (1 a 180) e `booking_step_min` (10/15/20/30/60); `memberships.bookable` (quem
  aparece na página — nem todo dono atende); `appointments.source` (`STAFF`/`ONLINE`); recurso `online_booking` no
  plano Negócio (o teste grátis roda nele).
- **API** (`internal/httpapi/booking.go`):
  - `GET`/`PUT /settings/booking` (dono/admin; ligar exige o recurso do plano → 403 `plan.feature_unavailable`).
  - Públicas, sem token: `GET /public/booking/{slug}` (nome, contato, serviços ativos, profissionais que atendem,
    dias abertos, "hoje" no fuso da empresa), `GET .../slots?service_id=&date=&staff_id=` e
    `POST .../appointments`. A empresa vem do slug e tudo roda em `WithTenant`, então o RLS vale. A página dá **404**
    (sem dizer o motivo) se o slug não existe, se o agendamento está desligado, se o plano não tem o recurso ou se a
    assinatura está só leitura.
  - `computeSlots` (função pura, testada): horários de início dentro do horário de funcionamento, respeitando a
    duração do serviço, o intervalo, a antecedência mínima e os atendimentos já marcados de cada profissional.
  - Ao agendar, a API **recalcula** os horários (não confia na página); "sem preferência" escolhe o profissional
    livre com menos atendimentos no dia; reaproveita o cliente com o mesmo email ou telefone (só dígitos) em vez de
    duplicar; dois cliques no mesmo horário → o banco recusa o segundo (`23P01` → 409 `booking.slot_taken`).
  - Proteção: limite por IP (120 leituras/min, **5 agendamentos a cada 10 min**, 429 `booking.too_many_requests`) e um
    campo-armadilha escondido: robô que preenche recebe "sucesso" e nada é gravado.
- **Frontend:** página pública `src/app/book/[slug]/page.tsx` (passos que vão aparecendo, dias abertos em linha,
  horários em grade, tela de confirmação; com 1 profissional o passo "profissional" some; ao dar conflito, recarrega os
  horários); aba `BookingTab.tsx` nas configurações; `booking.*`, `settings.booking.*` e `errors.booking.*` nos dois
  idiomas.

**Decisões tomadas sem confirmação (revisar):**
- O recurso fica só no plano **Negócio** (e no teste grátis) até os planos e preços serem decididos.
- O endereço do link é o `slug` criado no cadastro (ex.: `barbearia-do-ze-x7k2pq`); escolher um endereço próprio fica
  para depois.
- O cliente não precisa criar conta; telefone **ou** email obrigatório; o agendamento já entra como "agendado"
  (sem aprovação do dono).
- O horário de funcionamento é da empresa, não de cada profissional; não há intervalo de almoço/bloqueio por
  profissional (só os atendimentos marcados ocupam).
- O limite por IP usa o IP direto da conexão: atrás de um proxy/CDN, precisa ler o header encaminhado (TODO).

**Verificação:** `TestComputeSlots` (dia vazio, serviço que não cabe no fim, atendimento colado permitido, sobreposição,
dois profissionais, antecedência, intervalo de 15 min, sem profissionais, horário inválido), `TestRateLimiter`,
`TestPublicBookingInputValidate`; `go vet`, `go test ./...` (com a migration nova), `tsc`, `eslint`, `next build`;
716 chaves e 100 códigos de erro traduzidos. Ponta a ponta numa segunda instância, **26 cenários**: configurações
(teste tem o recurso, intervalo inválido, barbeiro barrado), página 404 desligada e slug inexistente, ligar com o dono
fora do agendamento, página pública sem dados privados, horários de um serviço de 60 min, dia além do limite e no
passado, serviço de outra empresa (404 pelo RLS), dono não agendável; agendar com "sem preferência" (vai para a
profissional, cliente existente reaproveitado pelo telefone em outro formato, aparece na agenda do dono), horários
ocupados somem, horário já tomado (409), **dois clientes ao mesmo tempo** (um 201, outro 409), robô no campo-armadilha,
6º agendamento do mesmo IP (429), desligar (404), assinatura só leitura (404), plano sem o recurso (404 e não liga).
**Não testei clicando no navegador.**

---

## 01/12/2026 — Configurações (negócio, conta e senha)

Commits `84dd570` (API) e `9db9f09` (frontend).

**O que:** a aba "Negócio" passa a salvar (nome, contato, endereço, site, CNPJ/CPF, moeda, fuso, duração padrão); cada
pessoa edita o próprio nome e email de login e troca a senha (precisa da atual). As três abas foram traduzidas. O
profissional (STAFF) vê só "Minha conta"; "Negócio" e "Horários" são de dono/admin.

**Como:**
- `internal/httpapi/settings_edit.go`: `PUT /settings/company` (dono/admin, assinatura ativa; `companyInput` com
  `normalize`/`validate`: nome 1–120, email opcional válido, telefone/CNPJ até 30, endereço/site até 200, moeda
  BRL/USD/EUR/GBP, fuso IANA válido e não "Local", duração 5–480); `GET`/`PUT /settings/account` (nome, email; email
  repetido → `auth.email_taken`); `PUT /settings/account/password` (senha atual errada → `account.wrong_password`;
  nova com as regras do cadastro). Conta e senha funcionam mesmo com a assinatura inativa (trocar uma senha vazada).
- Frontend: `BusinessTab`, `HoursTab` e `AccountTab` com `useTranslations` e `useApiError`; dias da semana pelo `Intl`;
  aviso "mudar a moeda não converte os valores"; selo do cargo no perfil; `errorMessage` (do Python) removido — com
  isso sumiram os 2 erros antigos de `eslint` em `settings/`.

**Junto, a pedido do usuário:** o painel (`dashboard/layout.tsx`) passou a ter a altura da janela (`h-dvh`): o menu
lateral e o cabeçalho ficam parados e só o conteúdo rola. Antes a página inteira rolava e, numa lista longa de
clientes, era preciso subir até o topo para clicar no menu.

**Decisões tomadas sem confirmação (revisar):** STAFF não vê as abas do negócio; trocar a senha **ainda não derruba
as outras sessões** (o JWT antigo vale até vencer; é o item "invalidar tokens" do TODO).

**Verificação:** `TestCompanyInputValidate` (15 casos), `TestCompanyInputNormalize`; `go vet`, `go test ./...`, `tsc`,
`eslint` em `settings/` sem erros, `next build`; 642 chaves e 88 códigos de erro traduzidos. Ponta a ponta, **26
cenários**: salvar o negócio (email em minúsculas), barbeiro lê as configurações novas, nome novo no cabeçalho,
campos opcionais limpos viram `null`, 7 validações (400 com `code`), barbeiro barrado (403), campo desconhecido (400);
barbeiro troca nome e email e entra com o email novo, email de outra conta (400), nome vazio e email inválido;
senha atual errada, curta e longa demais (400), troca (204), a antiga para de funcionar e a nova funciona, sem token (401).

---

## 01/12/2026 — PDFs: limite do teste grátis e cota diária

Commits `ce9bb59` (API) e `8c555b7` (frontend), junto com as duas entradas abaixo.

**O que** (pedido do usuário: o teste grátis roda no plano Negócio e podia exportar um ano inteiro; se 800 de cada
1.000 cadastros ficarem no teste, isso vira prejuízo): o teste grátis passa a ter os **menores** limites, seja qual for
o plano, e toda empresa tem uma **cota de PDFs por dia**.

**Como** (`exportlimits.go`):
- `exportLimitsFor(plano, status)`: `TRIALING` → `trialExportLimits` = **31 dias, 1.000 linhas, 10 PDFs/dia**
  (pior caso ~45 MB por ~35 ms). Pagos: Solo 31/1.500/**30 por dia**, Equipe 93/4.000/**60**, Negócio 366/8.000/**120**.
  Cancelado ou atrasado mantém os limites do plano (exportar é leitura, que continua liberada).
- `exportGate` conta os PDFs **iniciados** por empresa por dia (UTC); passou da cota → 429 `export.daily_limit` com
  `{max}`. Os contadores ficam em memória (zeram ao reiniciar e valem por instância do servidor; anotado no TODO).
- Cada exportação passou a ter três etapas: **valida** com consultas baratas (fuso, período, profissional), **pega a
  vaga** (só aqui conta na cota) e **busca os dados**. Um pedido inválido não gasta vaga nem cota.
- `GET /subscription` manda `export_limits.per_day`. A janela de exportação mostra "Até N PDFs por dia" e, no teste
  grátis, "cada PDF cobre até 31 dias; os planos pagos permitem períodos maiores (até um ano)".

**Decisões tomadas sem confirmação (revisar):** os números (teste 31 dias/1.000 linhas/10 por dia; cotas 30/60/120);
dia da cota em UTC (vira às 21h no horário de Brasília).

**Verificação:** `TestExportLimitsFor` (teste grátis nunca permite mais que nenhum plano pago; cancelado mantém o
plano), `TestExportGateDailyQuota` (3 de 3, o 4º recusado, outra empresa não é afetada, o dia seguinte zera; pedido
que não conseguiu vaga não conta); `go vet`, `go test ./...`, `tsc`, `next build`; 567 chaves e 80 códigos traduzidos.
Ponta a ponta, **12 cenários** do teste grátis (limites na assinatura, 32 dias/um ano/clientes de um ano recusados,
3 pedidos inválidos sem gastar cota, 10 PDFs no dia e o 11º com `export.daily_limit`, cota vale para clientes também,
outra empresa com cota própria, virar cliente pagante libera um ano, Solo pago com 30/dia) + os **32** anteriores
rodando como cliente pagante.

---

## 01/12/2026 — PDFs: período escolhido, limite por plano e fila

Commits `ce9bb59` (API) e `8c555b7` (frontend), junto com a entrada abaixo.

**O que** (pedido do usuário: gerar o PDF de um ano inteiro sem limite poderia derrubar o servidor): ao clicar em
"Exportar PDF", abre uma janela que **pede o período**, com atalhos (esta semana, este mês, mês passado, últimos 3
meses, este ano) e o aviso de quantos dias o plano permite. O limite depende do plano, e o servidor gera poucos PDFs
ao mesmo tempo.

**Medição** (`BenchmarkRenderPDF`, em `pdf_bench_test.go`): 1.000 linhas = 32 ms, 51 MB alocados, 128 KB;
5.000 = 111 ms, 223 MB; 10.000 = 212 ms, 437 MB, 1 MB de PDF. O gargalo é **memória** (~44 KB por linha), não CPU.
Um ano de uma barbearia de 3 cadeiras dá ~7.000 linhas (~300 MB por PDF).

**Como** (`internal/httpapi/exportlimits.go`):
- Limites por plano: **Solo 31 dias / 1.500 linhas**, **Equipe 93 dias / 4.000**, **Negócio (e teste grátis) 366
  dias / 8.000**. Plano desconhecido ou sem assinatura = Solo. Período acima do limite → 400 `export.range_too_long`
  com `{max}`; linhas além do limite são cortadas com uma nota no fim do PDF. `GET /subscription` passou a mandar
  `export_limits` para a tela.
- **Fila** (`exportGate`, no `Server`, não em variável global): no máximo **2 PDFs ao mesmo tempo** no servidor e
  **1 por empresa**. Quem não consegue vaga em 15 s (ou já tem um rodando) recebe **429** `export.busy` com
  `Retry-After: 5`. O lugar é pego antes da consulta ao banco (que também usa memória) e liberado no fim.
- PDF de clientes ganhou `?start=&end=` opcional (data de cadastro); a agenda passou a exigir o período.
- Frontend: `src/components/ExportDialog.tsx`, usado na agenda (começa com o período da tela e leva o filtro de
  profissional) e em clientes ("Todos os clientes" ou "Cadastrados no período"; leva a busca). Atalhos acima do
  limite ficam desabilitados; o botão só libera com período válido.

**Decisões tomadas sem confirmação (revisar):** os números dos limites (31/93/366 dias, 1.500/4.000/8.000 linhas);
2 PDFs simultâneos no servidor (subir quando houver máquina maior); 15 s de espera por vaga.

**Verificação:** testes novos `TestExportLimitsFor` (planos maiores nunca permitem menos), `TestCheckExportRange`
(31 vs 32 dias, um dia, mudança de horário de verão), `TestParseExportRange`, `TestExportGate` (mesma empresa
recusada, segunda vaga para outra empresa, espera e desistência, vaga liberada durante a espera, pedido cancelado
desiste na hora); `go vet`, `go test ./...`, `tsc`, `eslint`, `next build`; 564 chaves iguais e 79 códigos de erro
traduzidos. Ponta a ponta, **32 cenários** (os 17 anteriores ajustados + `export_limits` na assinatura, clientes
por período e acima do limite, agenda sem período, um ano no teste grátis e dois anos recusados, rajada de 4
exportações da mesma empresa com 429 `export.busy`, duas empresas ao mesmo tempo, Solo 31 dias ok e 32 recusados,
Equipe 3 meses ok e 4 recusados).

---

## 01/12/2026 — PDFs de clientes e da agenda

Commits `ce9bb59` (API, com as dependências novas no `go.mod`/`go.sum`) e `8c555b7` (frontend).

**O que:** os botões "Exportar PDF" das telas de clientes e de agenda passam a funcionar na API Go (antes chamavam
rotas que só existiam no Python). O PDF sai no idioma de quem exporta, com acentos certos, datas e dinheiro no
formato do idioma, cabeçalho da tabela repetido a cada página, "Página X de Y", data de geração e totais no fim.

**Como:**
- Dependências: `github.com/go-pdf/fpdf` (PDF em Go puro, sem cgo) e `golang.org/x/image` (fontes Go Regular e
  Bold, embutidas no binário; cobrem latim, cirílico e grego, mas **não** chinês/japonês).
- `internal/httpapi/pdf.go`: gerador de relatório em tabela reaproveitável (`renderPDF`), textos do PDF nos dois
  idiomas (`pdfTexts`, o idioma vem de `users.locale`), `formatMoney` (centavos → "R$ 1.234,56" / "$1,234.56"),
  `formatDate`, `fitText` (corta com "…" o que não cabe na coluna) e `pdfFilename` (nome ASCII seguro para o header).
- `internal/httpapi/exports.go`:
  - `GET /clients/export/pdf?q=` — **só dono/admin** (é a base inteira de clientes). Mesma busca da tela; todos os
    clientes que batem, em ordem alfabética, até 5.000.
  - `GET /appointments/export/pdf?start=&end=&staff_id=` — **todos os cargos** podem imprimir a agenda; a coluna
    "Valor" e os totais em dinheiro só vão para dono/admin. Período de até 93 dias, filtro opcional por profissional
    (precisa ser da empresa; senão 400 `staff.not_found`). Paisagem.
  - O PDF é montado na memória antes de responder (erro nunca manda meio arquivo); `Cache-Control: no-store`.
- CORS passou a expor `Content-Disposition`, para o navegador deixar o frontend ler o nome do arquivo.
- Frontend: `src/lib/download.ts` (salva usando o nome mandado pela API); clientes exportam com a busca atual e o
  botão some para o STAFF; a agenda exporta o período e o filtro de profissional da tela e mostra o erro traduzido.

**Decisões tomadas sem confirmação (revisar):** exportar clientes é só para dono/admin (dados pessoais/LGPD);
o profissional pode imprimir a agenda, sem valores; limite de 5.000 linhas por PDF.

**Verificação:**
- Testes novos: `TestFormatMoney` (BRL/USD/EUR/GBP, negativo, milhões, moeda desconhecida), `TestFormatDate`,
  `TestPDFTexts` (as mesmas chaves nos dois idiomas e os fallbacks), `TestPDFFilename` (acentos, espaços, aspas,
  só caracteres não latinos), `TestFitText`, `TestRenderPDF` (300 linhas em vários alfabetos → várias páginas;
  relatório vazio).
- `go vet`, `go test ./...`, `tsc`, `eslint` nos arquivos alterados, `next build`.
- Ponta a ponta numa segunda instância com os dados realistas (3 profissionais, ~1.800 agendamentos), **17 cenários**:
  PDF de clientes (200, `application/pdf`, nome do arquivo, CORS expondo o header), com busca, busca com byte
  inválido, STAFF barrado (403), sem token (401); agenda do mês (várias páginas), de um profissional, do barbeiro
  (sem valores), período invertido e maior que 93 dias (400), profissional inválido e de outra empresa (400), outra
  empresa tentando imprimir a agenda do meu barbeiro (400) e recebendo só a própria agenda vazia.
- Os PDFs gerados foram abertos e conferidos: acentos, colunas, quebras de página, rodapé e totais.

---

## 01/12/2026 — Aba de comissões, "Meus ganhos" e confirmação na agenda

Commit `669383f` (feito pelo usuário).

**O que** (pedido do usuário):
- Era difícil saber quanto pagar a cada profissional, e o profissional não via quanto ganhou. O "não muda quando
  concluo" era o atendimento do **dono, que está com 0%**: o banco calculava certo (o concluído do Rafael subiu a
  comissão dele para R$ 47,25), mas a tela não explicava nem mostrava o previsto.
- Na agenda, um profissional conseguia concluir, cancelar ou editar o atendimento de um colega sem nenhum aviso.

**Como:**
- `GET /reports/commissions` passou a mandar o **previsto** por profissional e no total (`expectedAppointments`,
  `expectedRevenue`, `expectedCommission`: agendados/confirmados do período × percentual atual) e ficou aberto para
  **STAFF**, que recebe **só a própria linha** (`scope: "self"`, filtro no SQL pelo id do token). Removido que só tem
  agendamentos futuros também aparece.
- Financeiro ganhou **abas** "Visão geral" e "Comissões". A aba de comissões (`CommissionsPanel`, modo `all`) tem
  cartões "A pagar neste mês", "Previsto" e "Total do mês", tabela por profissional (percentual, concluídos,
  faturado, a pagar, previsto), navegação por mês (até o mês seguinte) e um texto explicando quando a comissão é
  gravada e por que quem tem 0% não gera comissão.
- Página nova **"Meus ganhos"** (`/dashboard/earnings`, só no menu do STAFF): o mesmo painel em modo `self`, com
  "Você ganhou", "Previsto" e "Seu percentual" (avisa se o dono ainda não definiu). O menu lateral passou de
  `managerOnly` para `show: all | manager | staff`.
- Agenda: quando um **profissional** muda o status ou vai editar um atendimento **de outro profissional**, aparece
  "Este atendimento é de Rafael — Cliente, qua., 3 de dez. às 10:00, está agendado com Rafael. Tem certeza que quer
  marcar como cancelado?". Na exclusão (que já pedia confirmação) aparece "Este atendimento é de Rafael.".
  Dono/admin não recebem a pergunta (gerenciam a agenda de todos). É só uma proteção de tela, não uma permissão.

**Decisões tomadas sem confirmação (revisar):**
- A confirmação vale só para STAFF; dono e administrador não são perguntados.
- O "previsto" usa o percentual **atual**; o valor de verdade é gravado quando o atendimento é concluído.
- O dono não tem "Meus ganhos" (vê tudo no Financeiro).
- A opção do dono de **impedir** o profissional de mexer na agenda dos outros (regra na API) ficou para depois (TODO).

**Verificação:** `go vet`, `go test ./...`, `tsc`, `eslint` nos arquivos alterados, `next build`; 539 chaves iguais nos
dois idiomas. Ponta a ponta numa segunda instância: **43 cenários** de comissão (os 36 anteriores + barbeiro vê só a
própria linha e só o próprio faturamento, escopo `all` para o dono, previsto de agendado + confirmado a 50% sem mexer
no "a pagar", cancelado fora do previsto, barbeiro vê o próprio previsto, token de removido para de funcionar) e os
65 do financeiro. **Não testei clicando no navegador** (abas, "Meus ganhos", a pergunta na agenda).
Obs.: `eslint` acusa 2 erros antigos em `settings/` (arquivos que não mudaram).

---

## 01/12/2026 — Quem está logado, no cabeçalho

Commit `669383f` (feito pelo usuário).

**O que:** a pedido do usuário (era difícil saber com qual conta e cargo se está logado). O cabeçalho mostra sempre
o avatar com as iniciais, o **nome** e um **selo do cargo** (Dono em âmbar, Administrador em azul, Profissional em
verde) e, à esquerda, o **nome da barbearia** no lugar de "Espaço de trabalho". O menu da conta mostra
"Conectado como", nome, email, cargo e barbearia. No celular aparecem só as iniciais.

**Como:** `GET /auth/me` passou a mandar `company_name` (o login não muda: campo `omitempty`); componente
`RoleBadge.tsx`, usado no cabeçalho e na página Equipe; `Header.tsx` lê o `useSession()`.

**Verificação:** `go vet`, `go test ./...`, `tsc`, `eslint`; 515 chaves iguais nos dois idiomas; numa segunda instância,
`/auth/me` do dono e de um barbeiro com o nome da barbearia e o login inalterado. **Não vi no navegador.**

---

## 01/12/2026 — Comissão por profissional

Commit `669383f` (feito pelo usuário).

**O que:** o dono define, na página Equipe, o percentual de comissão de cada profissional (ex.: 40%). Cada atendimento
concluído gera a comissão de quem atendeu. Na página Financeiro há o cartão **Comissões**, mês a mês: atendimentos
concluídos, quanto cada um faturou, o percentual e a comissão, com total. As comissões entram como **custo** no
financeiro: lucro = faturamento − despesas − comissões (painel inicial, relatórios e gráficos).

**Como:**
- **Banco** (`00006_commissions.sql`): `memberships.commission_bps` (pontos-base: 4000 = 40%, de 0 a 10000) e
  `appointments.commission_cents`. Um **trigger** (`set_appointment_commission`) grava a comissão quando o atendimento
  vira concluído, ou quando muda o preço ou o profissional de um concluído; fora disso, mantém o valor. Assim, **mudar
  o percentual não reescreve o que já foi pago**, e todo caminho do código (criar, editar, mudar status) fica igual.
  Cancelar um concluído zera a comissão. Concluídos antigos ficaram com comissão 0.
- **API** (`internal/httpapi/commissions.go`):
  - `PUT /team/members/{id}/commission` `{percent, apply_from?}` — **só o dono**; `apply_from` (data) recalcula os
    concluídos daquele profissional a partir do dia, com o novo percentual. Membro removido ou de outra empresa: 404.
  - `GET /reports/commissions?from=&to=` (padrão: mês atual; no máximo 1 ano) — dono/admin, e só em planos com
    `staff_reports` (Equipe e Negócio; o teste grátis tem). Solo recebe 403 `plan.feature_unavailable`. Lista todos
    os membros ativos, mais os removidos que atenderam no período (`active: false`), ordenado pela comissão.
  - `GET /team` passou a mandar `commission_percent`.
  - `finance.go`: `sumMoney` e o relatório somam `commission_cents` dos concluídos; `expenses` inclui as comissões e
    há o campo `commissions` à parte; "Comissões" (`COMMISSIONS`) aparece nas despesas por categoria.
- **Frontend:** Equipe mostra "Comissão de X%" em cada pessoa (botão para o dono, texto para o admin) e um modal com o
  percentual e "Aplicar também aos atendimentos já concluídos neste mês" (marcado por padrão). Financeiro ganhou o
  `CommissionsCard` (navega por mês; aviso quando ninguém tem percentual; mensagem de plano no Solo), o cartão de
  despesas mostra "Inclui R$ X de comissões" e o texto dos lançamentos avisa para não lançar comissão à mão.

**Decisões tomadas sem confirmação (revisar):**
- Comissão é percentual **por profissional** (não por serviço) e sobre o **preço do atendimento**.
- **Só o dono** muda percentuais (é decisão de dinheiro); o administrador vê o relatório, mas não altera.
- Comissões entram automaticamente como custo no lucro. Se o dono também lançar "Salários" com o mesmo valor, conta
  duas vezes — o texto da tela avisa.
- Mudar o percentual vale para os próximos atendimentos; recalcular o mês é opcional (marcado por padrão no modal).
- O próprio barbeiro (STAFF) ainda não vê quanto ganhou — anotado no TODO.

**Verificação:**
- Testes novos: `TestPercentToBps` (inclui 37,5%, 0,01%, >100, negativo, NaN), `TestParseReportRange` (mês padrão,
  um dia, 365 dias, mais de um ano, invertido, incompleto); `TestBuildMonthly` com comissões.
- `go vet`, `go test ./...` (a migration nova sobe no pacote `database`), `tsc`, `eslint`, `next build`;
  514 chaves iguais nos dois idiomas e 76 códigos de erro traduzidos.
- Ponta a ponta numa segunda instância, **36 cenários**: admin e barbeiro não mudam percentual (403); 101% e −1%
  (400); id inválido, membro de outra empresa e dono de outra empresa (404); concluído de R$ 50 a 40% = R$ 20;
  agendado não gera; concluir pelo endpoint de status gera; trocar para 50% mantém o passado e o novo atendimento usa
  50%; `apply_from` recalcula 3; mudar o preço de um concluído recalcula; cancelar tira; dono com 0%; totais e ordem;
  admin vê o relatório, barbeiro não (403); outra empresa não vê nada; painel e relatórios com a comissão como custo
  (lucro 125 = 200 − 75) e `COMMISSIONS` nas categorias; removido continua no relatório como inativo e não pode ter o
  percentual alterado; plano Solo bloqueia o relatório (plano trocado direto no banco de teste).
- Os 50 + 15 cenários anteriores do financeiro continuam passando.

---

## 01/12/2026 — Financeiro: meses futuros nos gráficos

Commits `a1532db` (API) e `8364ee1` (frontend), junto com a entrada abaixo.

**O que:** a pedido do usuário, uma despesa lançada para um mês que ainda não chegou (ex.: comprar uma maquininha em
janeiro) passa a aparecer nos gráficos. Antes os gráficos paravam no mês atual e ela sumia.

**Como:**
- `finance.go`: depois do período escolhido, os gráficos vão até o último mês que tem um lançamento ou um agendamento
  (agendado/confirmado), no máximo **12 meses à frente** (`maxFutureMonths`, `monthsAfter`). Cada mês tem `future`.
- O lucro, o faturamento e as despesas do período (o número grande e os cartões) continuam só com o que **já aconteceu**;
  o futuro vai para `plannedIncome`/`plannedExpenses`. O "previsto" passa a incluir agendamentos futuros.
  Despesas por categoria, horários de pico e serviços mais agendados continuam só no período.
- Frontend: meses futuros com as barras mais claras, legenda "Planejado", "· Planejado" no tooltip e na tabela,
  uma nota explicando os meses claros, e os cartões mostram "+ R$ X já programados para os próximos meses".

**Decisões tomadas sem confirmação (revisar):** limite de 12 meses à frente; futuro fora do lucro do período.

**Verificação:** `TestMonthsAfter` (data do banco vem em UTC: 01/01 não pode cair em dezembro no fuso de São Paulo),
`TestBuildMonthly` com mês futuro; `go vet`, `go test ./...`, `tsc`, `eslint`; ponta a ponta numa segunda instância,
15 cenários novos (meses futuros até o agendamento mais distante, flags, totais sem o futuro, programados, previsto
com o agendamento futuro, limite de 12 meses, painel do mês sem o mês seguinte) + os 50 anteriores.

---

## 01/12/2026 — Financeiro

Commits `a1532db` (API) e `8364ee1` (frontend).

**O que:** o dono (ou um administrador) lança entradas que não vêm da agenda (venda de produtos, serviço avulso) e
despesas (aluguel, materiais...), edita e exclui. O painel inicial mostra o **faturamento do dia** (com quanto ainda
está previsto para hoje) e o **lucro do mês** (entradas e saídas). A página "Relatórios" virou **"Financeiro"**:
lucro ou prejuízo do período (3, 6 ou 12 meses), faturamento, previsto, despesas, gráficos por mês, horários de pico,
serviços mais agendados e a lista de lançamentos. Tudo traduzido (pt-BR e inglês), com datas e dinheiro no formato
do idioma e na moeda da empresa. O barbeiro (STAFF) vê só a contagem de clientes e de agendamentos de hoje.

**Como:**
- **API** (`internal/httpapi/transactions.go`): `GET/POST /transactions`, `PUT/DELETE /transactions/{id}`, na tabela
  `transactions` que já existia (com RLS e o `CHECK` das categorias). Lista paginada (`pageResponse`) com
  `?type=INCOME|EXPENSE`, `?from=&to=` (inclusive) e `?q=` na descrição, ordenada por data. Filtros desligados com
  `NULL` numa query só. Valor de 0,01 a 10.000.000 (frações de centavo que arredondam para 0 são recusadas), data
  entre 2000 e 2100. Só dono/admin; escrita com `requireWriteAccess`.
- **API** (`internal/httpapi/finance.go`):
  - Regra do dinheiro num lugar só (comentário no topo do arquivo; ver também CONTEXTO.md).
  - `GET /dashboard/stats` (todos os cargos): `clients`, `appointmentsToday` (sem cancelados/faltas), `currency` e
    `finance` (`today`, `month`, `expectedToday`) — `finance` é `null` para STAFF, ou seja, a API nem manda os valores.
  - `GET /analytics?months=3|6|12` (só dono/admin): mesmo formato que a página já lia, calculado com `GROUP BY` no
    banco (uma consulta por bloco, sem consulta por item). Meses, dias e horas no **fuso da empresa**
    (`AT TIME ZONE`, `monthRange`). Contas em centavos (`int64`), convertidas só na resposta.
- **Correção encontrada no teste:** `?q=` com bytes que não são UTF-8 (o Git Bash manda acentos em Latin-1) dava
  **500** na busca de lançamentos **e de clientes**. `searchPattern` agora descarta bytes inválidos (`strings.ToValidUTF8`).
- **Frontend:**
  - `dashboard/page.tsx`: cartões de clientes, agendamentos de hoje e, para dono/admin, faturamento de hoje e lucro do mês
    (vermelho se negativo); datas da atividade recente no formato do idioma.
  - `analytics/`: página, gráficos, cartão e formatadores traduzidos (`analytics.*` nos dois `messages`);
    `makeFormatters(currency, locale)`, nomes de mês e dia da semana pelo `Intl`.
  - `TransactionsCard.tsx`: usa `/transactions` (antes chamava `/incomes` e `/expenses`, que não existem no Go),
    paginado de 10 em 10, filtro Tudo/Entradas/Despesas, **editar** (novo) e excluir; o valor aceita "45,90",
    "45.90" e "1.234,56" (`parseAmount`). Erros da API traduzidos pelo `code`.
  - Menu: "Relatórios" → "Financeiro" (mesma rota `/dashboard/analytics`).
- Neste PC foi preciso `npm ci` no frontend: o `next-intl` não estava instalado (o `node_modules` era antigo).

**Decisões tomadas sem confirmação (revisar):**
- Uma rota `/transactions` com `type`, em vez de `/expenses` e `/incomes` separadas como no Python.
- "Serviços mais agendados" conta o faturamento **só dos concluídos** (o Python somava todos os não cancelados).
- O painel troca "total de agendamentos" (desde sempre) por **agendamentos de hoje**, e "faturamento total" por
  faturamento de hoje + lucro do mês.
- "Previsto para hoje" inclui agendados/confirmados de horários que já passaram (não foram marcados como concluídos).
- Uma entrada na categoria "Serviços" soma com os atendimentos concluídos (era assim no Python). Pode contar duas vezes
  se o dono lançar à mão um atendimento que já está na agenda — anotado no TODO.
- Busca sem acento ("lamina" não acha "Lâminas") fica para depois (`unaccent`), anotado no TODO.

**Verificação:**
- Testes novos: `TestTransactionInputNormalize`, `TestTransactionInputValidate` (17 casos), `TestParseTransactionFilter`,
  `TestMonthRange` (virada de ano e meia-noite no fuso de São Paulo), `TestBuildMonthly` (mês com prejuízo, separação
  agenda/entradas/previsto), `TestSortedCategories`; `TestSearchPattern` ganhou acento e byte inválido.
- `go vet`, `go test ./...` (inclusive RLS e migrations no pacote `database`), `tsc`, `eslint`, `next build`;
  477 chaves iguais nos dois idiomas e os 71 códigos de erro traduzidos nos dois.
- Ponta a ponta numa segunda instância (porta 8091, banco separado em `tmp/`, apagado no fim), **50 cenários**:
  painel e relatórios vazios (listas `[]`); período inválido (400); categoria de outro tipo, valor zero, data inválida,
  descrição em branco (400 com `code`); criar (201, tipo e categoria normalizados); listar, filtrar por tipo e período,
  buscar, paginar; período invertido (400); editar (200) e id inexistente/inválido (404); **outra empresa** não vê,
  não edita e não exclui (404) e tem faturamento 0; agendamentos concluído/agendado/cancelado hoje e concluído no mês
  passado → faturamento de hoje 95,90 (50 + 45,90), despesas 1000, lucro −904,10, previsto 50, totais de 3 meses,
  coluna do mês passado, por serviço, por categoria e horário de pico às 09h no fuso da empresa; **STAFF** com
  `finance: null` e 403 em relatórios e lançamentos; excluir (204); sem token (401).
- Busca com acento via `node` (UTF-8 de verdade): "LÂMINA" e "lâmina" acham "Lâminas".
- `next dev` contra a API de teste: painel e financeiro respondem 200 em pt-BR e inglês, sem erro no log.
  **Não testei clicando no navegador** (gráficos, formulário de lançamento): vale uma olhada.

---

## 30/11/2026 — Equipe e permissões

Commits `99ccca4` (API) e `89e1407` (frontend).

**O que:** o dono (ou um administrador) convida profissionais por um **link**, que manda pelo WhatsApp ou copia.
Quem recebe cria nome e senha e já entra na barbearia. Na página "Equipe" dá para mudar o cargo (Administrador ou
Profissional), remover alguém e revogar convites. O barbeiro (STAFF) não vê a equipe, os relatórios nem os valores
de faturamento. O limite de profissionais do plano passa a valer.

**Como:**
- **Correção de segurança** (`middleware.go`): o `requireAuth` agora confere no banco, a cada requisição, se a pessoa
  ainda é membro da empresa e lê o cargo atual. Antes, alguém removido continuava acessando por até 7 dias (validade
  do token), e uma troca de cargo só valia no próximo login. `requireManager` passou a só checar o cargo já carregado.
  Login de quem foi removido de tudo responde 403 `auth.no_company`.
- **Remover = desativar** (`00005_membership_removed_at.sql`): `memberships.removed_at`. Apagar a linha limparia o
  profissional dos agendamentos antigos (a FK é `ON DELETE SET NULL`) e perderia o histórico e a futura comissão.
  As cinco consultas de membros passaram a filtrar `removed_at IS NULL`.
- **API** (`internal/httpapi/team.go`):
  - `GET /team` (membros, convites pendentes, `max_staff` do plano), `POST /team/invitations`,
    `DELETE /team/invitations/{id}`, `PATCH /team/members/{id}` (cargo), `DELETE /team/members/{id}` — só OWNER/ADMIN.
  - Públicas: `GET /invitations/{token}` (nome da barbearia, email, cargo) e `POST /invitations/{token}/accept`
    (cria a conta, entra na empresa e devolve o token de login).
  - Token do convite: 32 bytes aleatórios; o banco guarda só o SHA-256 (um vazamento do banco não dá links válidos).
    Vale 7 dias e uma vez; o aceite usa `SELECT ... FOR UPDATE` para dois cliques não usarem o mesmo convite.
  - Regras: ninguém altera a si mesmo nem o dono; convite novo para o mesmo email substitui o anterior; convite
    pendente ocupa uma vaga do plano; o limite é conferido de novo no aceite (o plano pode ter mudado).
- **Frontend:**
  - `Session.tsx`: contexto com o usuário logado e `isManager`, carregado uma vez no layout do painel.
  - Menu: novo item "Equipe" (só dono/admin); "Relatórios" também passou a ser só dono/admin; "Agenda" subiu para
    logo depois de "Visão geral".
  - Página `/dashboard/team`: membros com cargo editável, remover com confirmação, convites pendentes com revogar,
    contador de vagas do plano, modal de convite que mostra o link com "Copiar" e "Enviar pelo WhatsApp"
    (`wa.me` com a mensagem pronta).
  - Página pública `/invite/[token]`: mostra a barbearia e o cargo, pede nome e senha, entra direto no painel.
  - STAFF não vê o card de faturamento no painel inicial nem os valores no resumo da agenda (só a contagem).

**Decisões tomadas sem confirmação (revisar):**
- Convite por link (sem envio de email, que exigiria contratar um serviço). Dá para trocar por email depois.
- Uma conta pertence a uma barbearia só: convidar um email que já tem conta no Bizly é recusado (`team.email_in_use`).
- Administrador também pode convidar, mudar cargos e remover (menos o dono). Só o dono não pode ser alterado.
- Os agendamentos futuros de quem é removido ficam como estão; o dono reatribui se quiser.
- Esconder telas do STAFF é só visual: a regra de verdade é da API (as rotas de financeiro, quando portadas,
  precisam usar `requireManager`).

**Verificação:**
- Testes novos: `TestInviteToken` (tamanho, hash diferente do token, tokens únicos) e `TestIsManager`.
- `go vet`, `go test ./...`, `tsc`, `eslint`; 360 chaves iguais nos dois idiomas e 62 códigos de erro traduzidos.
- Ponta a ponta numa segunda instância, 28 cenários: equipe inicial; convidar (201, email normalizado); cargo e email
  inválidos; convidar quem já é da equipe e o dono de outra barbearia (409); ver convite público; token falso (404);
  senha curta; aceitar (201, já logado); reusar o link (404); STAFF barrado na equipe (403) mas vendo os profissionais e
  agendando; promover a ADMIN e o **mesmo token** passar a ter acesso; ADMIN tentando mudar o dono e o dono a si mesmo
  (400); outra empresa tentando remover (404); remover (204), e o token do removido virar 401 na hora; login do
  removido (403); agendamento antigo mantendo o nome; plano Solo bloqueando convite (403 com `max`); revogar convite e
  o link deixar de funcionar.
- Com a API e o `next dev` rodando: página Equipe (pt-BR), página do convite (pt-BR e en), aceite com CORS liberado,
  barbeiro com `/me` = STAFF, barrado na equipe e com a agenda abrindo.
- Dados de teste ficaram no banco de desenvolvimento: um barbeiro "Barbeiro Teste" na empresa da conta demo.

---

## 30/11/2026 — Agenda

Commits `eabe0ce` (API) e `b587e09` (frontend).

**O que:** a agenda funciona na API Go, com o profissional de cada atendimento. Marcar, editar, mudar status
(agendado, confirmado, concluído, cancelado, faltou), excluir, ver por dia/semana/mês e o histórico de um cliente.
Um profissional não pode ter dois atendimentos ao mesmo tempo — e quem garante isso é o próprio banco.
A tela da agenda foi traduzida inteira e ganhou o campo "Profissional" e o filtro por profissional.

**Como:**
- **Banco** (`00004_appointment_overlap.sql`): extensão `btree_gist` e a *exclusion constraint* `appointments_no_overlap`
  (mesma empresa + mesmo profissional + intervalos `[início, fim)` que se cruzam), ignorando cancelados e faltas.
  Atendimentos emendados (10:00–10:30 e 10:30–11:00) são permitidos.
- **API** (`internal/httpapi/appointments.go`):
  - `GET /appointments` com três modos: `?start=&end=` (período, até 93 dias, no máximo 2000 itens), `?customer_id=`
    (histórico do cliente, 100 mais recentes) e sem parâmetro (50 mais recentes, para o painel). Uma consulta só,
    com `JOIN` em serviço, cliente e profissional (sem uma consulta por linha).
  - `POST`, `PUT /{id}`, `PATCH /{id}/status`, `DELETE /{id}` — todos os cargos podem usar, com assinatura ativa.
  - Datas e horas são interpretadas no **fuso da empresa** (`companies.timezone`); o banco guarda em UTC.
    `cmd/api/main.go` importa `time/tzdata` para os fusos funcionarem no Windows e em imagens Docker mínimas.
  - Regras portadas do Python: cliente cadastrado ou avulso (nome guardado no agendamento); duração e preço vêm do
    serviço quando não informados; sem serviço, usa (ou cria) o "Atendimento geral"/"General appointment" no idioma
    de quem agendou; horário de funcionamento (dia fechado, fora do horário, não atravessa a meia-noite) com a opção
    "agendar mesmo assim"; reativar um cancelado verifica conflito de novo.
  - Novo em relação ao Python: profissional (`staffId`, padrão = quem está logado, precisa ser membro da empresa);
    conflito **por profissional**; serviço desativado não pode ser escolhido em agendamento novo.
  - Conflito responde 409 com `params` (`name`, `start`, `end`) para o frontend montar "Esse horário conflita com Maria
    (10:00–10:30)". Se dois pedidos chegam juntos e o banco recusa (`23P01`), responde `appointment.slot_taken`.
  - `httpError` + `writeHTTPError` (em `respond.go`): erros criados dentro da transação, escritos pelo handler depois.
- **Rotas que a agenda usa** (`internal/httpapi/settings.go`): `GET /settings/company` (moeda, fuso, duração padrão),
  `GET` e `PUT /settings/hours` (semana inteira; `PUT` só dono/admin) e `GET /members` (lista de profissionais).
- **Frontend (agenda):**
  - Corrigido um bug que já existia: a agenda esperava uma lista em `/clients`, que desde a paginação devolve
    `{items, ...}`; o seletor de clientes estava vazio. Agora busca os 100 mais recentes (`?limit=100`).
  - Campo "Profissional" no formulário (padrão: quem está logado, ou o filtrado) e profissional na lista, nos detalhes
    e no calendário. Filtro por profissional na barra (aparece com 2+ pessoas; vale para calendário e lista).
  - Cadastrar cliente pelo formulário exige email **ou** telefone (antes exigia email).
  - Tradução completa (status, ações, formulário, lista, calendário, detalhes, resumo do período com plural);
    datas e dinheiro no formato do idioma. `useApiError` passou a preencher os `params` das mensagens.
  - Serviço desativado continua aparecendo no formulário só quando se edita um agendamento que já o usa.

**Decisões tomadas sem confirmação (revisar):** todos os cargos (inclusive STAFF) veem e mexem na agenda de todos;
duração do agendamento de 5 a 720 min (o Python usava isso; serviços vão até 480); o seletor de clientes da agenda
carrega só os 100 mais recentes — para barbearias com muitos clientes, trocar por busca na API.

**Verificação:**
- Testes novos: `TestAppointmentInputValidate` (11), `TestAppointmentInputNormalize`, `TestValidateHours` (8) e
  `TestAppointmentResponseUsesCompanyTimeZone` (01:30 UTC vira 22:30 do dia anterior em São Paulo).
- `go vet`, `go test ./...` (inclusive as migrations no pacote `database`), `tsc` e `eslint` sem erros;
  293 chaves iguais nos dois idiomas e os 49 códigos de erro traduzidos.
- Ponta a ponta numa segunda instância (porta 8091, banco separado), 26 cenários: agendar; conflito do mesmo
  profissional (409 com nome e horário); mesmo horário com outro profissional (ok); emendado (ok); fora do horário
  (400) e "agendar mesmo assim" (ok); domingo fechado; cancelado em horário ocupado (ok) e reativá-lo (409); concluir;
  atendimento geral criado sozinho; cliente cadastrado e histórico dele; funcionário agendando para si;
  **insert sobreposto direto no banco recusado pela constraint**; período, período > 93 dias e invertido (400);
  outra empresa não vê nem altera (404); data inválida; profissional de outra empresa; serviço desativado; excluir
  (204) e excluir de novo (404); sem token (401).
- API rodando com o banco de desenvolvimento (migration 4 aplicada) e o `next dev` do usuário: todas as rotas que a
  agenda chama respondem 200 e a página sai em pt-BR e em inglês.

---

## 30/11/2026 — Serviços

Commits `cc04283` (API) e `e752c3b` (frontend).

**Contexto:** um barbeiro disse que pagaria R$ 80/mês pela lista principal de recursos e até R$ 150 com WhatsApp e
link de agendamento. A ordem de trabalho foi refeita em cima disso (ver "Onde paramos" no CONTEXTO); serviços é o 1º passo.

**O que:** cadastro de serviços (nome, descrição, duração, preço) funcionando na API Go, com a aba de configurações traduzida.
Serviço que já tem agendamento não é apagado: é desativado, some das opções de novos agendamentos e pode ser reativado.

**Como:**
- **API** (`internal/httpapi/services.go`):
  - `GET /api/v1/services` (todos os cargos; só ativos, ou todos com `?include_inactive=true`; máximo 500),
    `POST`, `PUT /{id}` e `DELETE /{id}` (só OWNER/ADMIN, com assinatura ativa).
  - `serviceInput` com `normalize()`/`validate()`: nome 1–120, descrição até 500, duração 5–480, preço 0–1.000.000.
    `is_active` opcional no `PUT` (`COALESCE`, `nil` mantém o valor).
  - Dinheiro: entra em reais (`49.9`), grava em centavos com `amountToCents` (`math.Round`), sai com `centsToAmount`.
    `serviceRow` (colunas `duration_min`, `price_cents`) e `response()` separam o formato do banco do JSON.
  - `DELETE`: dentro da transação, se existe agendamento com o serviço, faz `UPDATE ... is_active = false` e responde 200
    com o serviço; senão apaga e responde 204. Id inexistente, de outra empresa ou malformado = 404 (`isNotFound`).
- **Permissão por cargo** (`middleware.go`): `requireManager` lê o cargo em `memberships` a cada requisição (não confia no
  token, que vale 7 dias). STAFF recebe 403 `forbidden`.
- Erros novos: `forbidden` e `service.*` (6), traduzidos nos dois idiomas.
- **Frontend:** serviços ganharam **página própria** (`/dashboard/services`, item "Serviços" com ícone de tesoura no menu,
  logo abaixo de "Clientes"), a pedido do usuário: dentro das configurações ficava escondido, e serviço é algo que o
  barbeiro mexe com frequência. A aba saiu das configurações (o arquivo foi movido com `git mv`), e o link
  "Add services" do formulário da agenda aponta para a página nova. A página é traduzida, mostra o preço no formato do
  idioma (`Intl.NumberFormat(locale)`), selo "Inativo", botão "Reativar", aviso quando a exclusão vira desativação,
  e tem `maxLength` nos campos. O topo das configurações (título e abas) também foi traduzido; as outras abas, não.
  A agenda continua pedindo `GET /services` sem parâmetro, então só recebe serviços ativos.

**Decisões tomadas sem confirmação (revisar):** listar só ativos por padrão (protege a agenda de oferecer serviço
desativado); excluir sem uso apaga de verdade, com uso desativa (mesma rota, resposta diferente).

**Verificação:**
- Testes novos: `TestServiceInputValidate` (12 casos, limites incluídos) e `TestAmountToCents` (inclusive `0.1+0.2`).
- `go vet`, `go test ./internal/...`, `tsc` e `eslint` nos arquivos alterados; script confirmou 172 chaves iguais em
  `en.json`/`pt-BR.json` e os 28 códigos de erro traduzidos.
- Ponta a ponta numa **segunda instância** da API (porta 8091, banco separado em `tmp/`), para não derrubar a do usuário:
  17 cenários — criar (201, `49.9`), duração 481 e preço negativo (400 com código), editar, empresa B sem acesso ao
  serviço da A (404) e lista vazia para B, funcionário STAFF lista (200) mas não cria nem exclui (403), excluir sem uso (204),
  excluir com agendamento (200, `is_active: false`), lista padrão sem ele e `include_inactive` com ele, reativar,
  id malformado (404), sem token (401).
- Página nova pedida ao `next dev` do usuário: `/dashboard/services` responde 200 com os textos em pt-BR e o link no menu;
  configurações com três abas.

---

## 30/11/2026 — Idiomas (inglês e pt-BR)

Commits `6432b5f` (API) e `63aa89b` (frontend).

**O que:** o sistema passou a ter inglês e português do Brasil. Traduzidos agora: cabeçalho, menu lateral, aviso de assinatura,
rodapé, login, cadastro, recuperação de senha, clientes e o painel inicial (incluído depois que o usuário viu ele em inglês;
é a primeira tela após o login). As outras páginas (agenda, configurações, relatórios, landing) ficam para quando forem portadas.

Também: o aviso de teste grátis aparecia com fundo claro no tema escuro. As cores `primary-light/border/dark` e
`danger-light/border/dark` ganharam versão escura em `globals.css`. No painel, o faturamento é formatado pelo idioma
(`Intl.NumberFormat`), mas sem símbolo de moeda, porque a rota de estatísticas ainda não manda a moeda da empresa.
O selo de status dos agendamentos recentes continua em inglês até a agenda ser traduzida.

**Como:**
- **API — erros com código** (`internal/httpapi/errors.go`): tipo `apiError{Code, Detail}` e uma variável por erro
  (21 no total, ex.: `client.email_taken`). `writeError` agora recebe um `apiError` e responde `{"code", "detail"}`;
  o `detail` continua o texto em inglês de antes, então nada quebrou. `validate()` dos clientes devolve `apiError`,
  e `asAPIError(err)` transforma qualquer outro erro em `internal_error`, sem vazar detalhes internos.
  As mensagens antigas foram trocadas pelas variáveis com um script (`perl`), conferido pelo compilador.
- **API — idioma por usuário:** migration `00003_user_locale.sql` (`users.locale`, `en` ou `pt-BR`, padrão `en`).
  Register aceita `locale` (valor desconhecido vira `en`, via `normalizeLocale`); login e `/me` devolvem o idioma.
  `GET /me` passou a ler nome, email e idioma do banco (antes o nome voltava vazio).
  `PATCH /api/v1/auth/me` troca o idioma; filtra por `id` do token porque `users` não tem RLS; não exige assinatura ativa.
- **Frontend:**
  - `next-intl` 4.16.2, modo sem idioma na URL. `src/i18n/request.ts` escolhe o idioma pelo cookie `NEXT_LOCALE`
    e, sem cookie, pelo `Accept-Language` do navegador (`pt*` → pt-BR, resto → en). `next.config.ts` com o plugin.
  - `layout.tsx`: `<html lang>` com o idioma atual, `NextIntlClientProvider`, descrição da página traduzida.
  - Textos em `messages/en.json` e `messages/pt-BR.json` (116 chaves cada). Plural pelo ICU
    (ex.: "Faltam # dias no seu teste grátis", "# clientes").
  - `useApiError()` (`src/lib/apiError.ts`): traduz pelo `code`; se não conhecer, usa o `detail`.
  - `LocaleSwitcher`: grava o cookie, salva na conta com `PATCH /me` quando logado e recarrega a página.
    Fica no menu da conta e no topo do login, cadastro e recuperação de senha.
  - Login grava o cookie com o idioma da conta. Cadastro envia o idioma atual.
  - Datas da lista de clientes formatadas com o idioma do app (`toLocaleDateString(locale)`).
  - De passagem: `aria-label` em botões só com ícone (paginação, ações, fechar), o formulário de recuperação de senha
    não chamava `preventDefault` (`e.preventDefault` sem parênteses), o rótulo "Company Name" do modal de cliente virou "Nome",
    e um aviso antigo do lint (`clientToDelete && ...`) foi corrigido.
  - O `next dev` gera `bizly-frontend/AGENTS.md` e `CLAUDE.md` (avisos do Next 16 para agentes de IA); commitados para não reaparecerem.

**Decisões tomadas sem confirmação (revisar):** idioma sem prefixo na URL (para SEO da landing em vários idiomas,
pode valer mudar para `/pt-BR/...` depois); português escolhido para qualquer variante `pt*` do navegador, inclusive pt-PT;
o idioma da conta vence o do aparelho no login.

**Verificação:**
- Go: testes novos (`TestAsAPIError`, `TestWriteErrorBody`, `TestNormalizeLocale`), `go vet` e `go test ./...`.
- Script conferindo que `en.json` e `pt-BR.json` têm as mesmas chaves e que os 21 códigos de erro da API têm tradução nos dois.
- `tsc` e `eslint` sem erros nos arquivos alterados.
- Ponta a ponta (API + Next.js rodando): migration 3 aplicada; cadastro com `pt-BR` salvo; idioma inválido virou `en`;
  `/me` com nome; `PATCH` para `en` funcionou e `fr` deu 400 `invalid_locale`; erros saem com `code`;
  CORS libera `PATCH`. HTML do Next: `/login` com cookie pt-BR e com navegador em português saem em pt-BR
  (`<html lang="pt-BR">`), navegador em alemão sai em inglês; cadastro e clientes (logado) saem traduzidos nos dois idiomas.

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
