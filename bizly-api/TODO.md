# TODO

Foco do produto: barbearias e salões com poucos funcionários (às vezes só o dono).
Quem usa: dono e equipe. Página de agendamento para o cliente final fica para depois.

## Prioridade

- [x] **Paginação nas listas.** Feita nos clients. As próximas listas (appointments, expenses, incomes)
  já nascem paginadas, usando `parsePagination`, `searchPattern` e `pageResponse[T]`.
- [ ] **Planos e assinatura** (ver seção "Planos"). Estrutura, preços em BRL e landing prontos; falta o pagamento.
- [x] **Idiomas** (ver seção "Idiomas"). Estrutura pronta; páginas restantes são traduzidas quando forem portadas.

## Antes de colocar clientes reais

- [x] **Invalidar tokens no logout e na troca de senha.** Tabela `sessions` (migration 00009), id da sessão no
  `jti` do token, conferido no `requireAuth`. Logout encerra este aparelho; troca de senha e "Sair de todos os outros
  aparelhos" encerram os outros.
- [x] **Cookie `HttpOnly` criado pela API** (`bizly_session`, SameSite=Lax, Secure em produção). O frontend chega
  na API pelo próprio domínio (rewrite `/api/*` do Next).
- [x] **Parâmetros do argon2id** da OWASP (19 MiB, 2 iterações): login em ~27 ms e 19 MB (antes 14 ms e 64 MB).
  Hashes antigos são refeitos no próximo login.
- [x] **Limite de tentativas:** login 10 por e-mail e 30 por IP a cada 15 min; cadastro 10 por IP por hora (429).
  Em memória: com mais de uma instância da API, passar para o banco ou Redis.
- [x] Deploy grátis na Oracle (`deploy/oracle/`), com o Caddy sobrescrevendo o `X-Forwarded-For`.
- [x] Deploy grátis sem servidor (`deploy/free/`: Neon + Render + Vercel). A Vercel manda `X-Origin-Secret`
  (`PROXY_SECRET`) e só então a API confia no `X-Forwarded-For`.
- [ ] Conferir no primeiro deploy do `deploy/free` se o IP gravado em `sessions` é o do visitante (passo 5 do README).
- [ ] Pôr `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` no Render (`go run ./cmd/vapid-keys`) e testar o aviso num celular
  Android e num iPhone com o app instalado.
- [ ] Antes do primeiro cliente pagante: tirar o site da Vercel Hobby (proíbe uso comercial) → Netlify ou VPS.
- [ ] Backup fora da máquina (hoje só local, 14 dias).
- [ ] **Outros deploys: o proxy na frente do Next (Caddy/nginx/CDN) tem que sobrescrever `X-Forwarded-For`** com o IP real.
  O Next só preenche esse cabeçalho quando ele não vem, e a API confia na última entrada vinda do Next local; sem isso
  o cliente forja o IP e escapa dos limites por IP (o limite por e-mail continua valendo). Se o Next e a API ficarem
  em máquinas diferentes, use o segredo compartilhado (`PROXY_SECRET`, como no `deploy/free`).
- [x] **Recuperação de senha sem e-mail** (03/12): o admin gera em `/admin` um link de uso único (24 h) e manda por
  WhatsApp; `/passwordreset` leva ao suporte. Automático por e-mail só quando houver SMTP (ex.: Resend).
- [x] **Termos de uso e Política de privacidade** (02/12). Texto não revisado por advogado; configurar `SUPPORT_CONTACT`.
- [x] **Contato de suporte** (03/12): WhatsApp no rodapé, na janela de sugestões e na página de senha.
- [ ] Pôr `NEXT_PUBLIC_SUPPORT_WHATSAPP` (só dígitos, com 55) na Vercel e fazer novo deploy (sem ele o botão some).
- [ ] **Visual do painel** no mesmo estilo da landing (fonte dos títulos, cor de tinta).

- [x] **Área de administrador** (`/admin`, 02/12): 2FA obrigatório, e-mails só no servidor, auditoria.
  Configurar `ADMIN_EMAILS` e `ADMIN_TOTP_SECRET` no Render (`go run ./cmd/admin-totp`).

## Planos

- [x] Planos Solo (1 profissional), Team (até 10) e Business (ilimitado) na migration `00002_plans.sql`.
- [x] Preços por moeda na tabela `plan_prices` (base + profissionais incluídos + valor por profissional extra).
- [x] Register cria a assinatura em teste grátis de 14 dias, no plano Business (tudo liberado).
- [x] Acesso por status: `ACTIVE` e teste em andamento = tudo; `PAST_DUE` = tudo por mais 7 dias após o fim do período;
  teste vencido e `CANCELED` = só leitura. Escritas bloqueadas respondem **402**. Aplicado nas rotas de escrita dos clients.
- [x] `GET /api/v1/plans?currency=BRL` (público) e `GET /api/v1/subscription`. Aviso de teste/só leitura no painel.
- [x] **Preços em BRL** (migration 00010): Solo R$ 59,90, Equipe R$ 119,90, Negócio R$ 199,90, fixos por plano.
- [ ] Preços em USD/EUR: só depois de abrir conta para receber em moeda estrangeira.
- [ ] Toda rota de escrita nova usa `s.requireAuth(s.requireWriteAccess(...))`.
- [ ] Aplicar o limite de profissionais (`max_staff`) quando existir o convite de membros.
- [ ] Recursos do plano (`features`: `staff_reports`, `multi_location`) conferidos quando esses recursos existirem.
- [ ] Página de escolher plano e trocar de plano; link no aviso do painel.
- [x] Landing nova com os planos reais (lê `GET /api/v1/plans?currency=BRL`).
- [ ] Integração com o provedor de pagamento (Stripe / Asaas) e webhooks atualizando `subscriptions`.
- [ ] Ao ligar o pagamento: `trialDays` volta a 14, cota do teste volta a ~50, e os textos de "60 dias" (landing,
  cadastro, termos, README) voltam a 14.

## Idiomas

- [x] `next-intl` com inglês e pt-BR, sem idioma na URL (cookie `NEXT_LOCALE`, depois o idioma do navegador).
- [x] A API devolve `{"code", "detail"}`; erros centralizados em `errors.go`; o frontend traduz pelo código (`useApiError`).
- [x] Idioma salvo por usuário (`users.locale`), enviado no register, devolvido no login e no `/me`, trocado com `PATCH /api/v1/auth/me`.
- [x] Traduzidos: cabeçalho, menu lateral, aviso de assinatura, rodapé, login, cadastro, recuperação de senha e clientes.
- [ ] Traduzir a landing page (o painel inteiro já está traduzido).
- [ ] Datas e moedas pelo idioma: clientes usa `toLocaleDateString(locale)`; repetir nas próximas páginas
  (dinheiro com `Intl.NumberFormat(locale, { style: "currency", currency })`, moeda da empresa).
- [ ] Novos idiomas (alemão, francês): arquivo em `messages/`, `locales` em `src/i18n/config.ts`,
  `supportedLocales` em `locale.go` e o `CHECK` de `users.locale` (migration nova).

## Clients

- [x] `GET /api/v1/clients/export/pdf` (dono/admin, com a busca da tela)
- [ ] PDF com nomes em chinês/japonês: a fonte Go não tem esses caracteres (embutir uma fonte CJK se precisar).
- [ ] Exportar também em CSV/Excel (para o contador), se pedirem. CSV custa bem menos memória que PDF.
- [ ] Revisar os limites de exportação por plano e a fila (2 simultâneos) quando houver servidor de produção.
- [ ] Cota diária de PDFs está em memória (zera ao reiniciar, vale por instância): mover para o banco ou Redis
  quando houver mais de uma instância da API.
- [ ] Relatório muito grande: gerar em segundo plano e avisar quando estiver pronto, em vez de esperar na hora.

## Services

- [x] CRUD na API e página própria no frontend (`/dashboard/services`, traduzida). Serviço usado em agendamentos é **desativado**, não apagado,
  e pode ser reativado. Duração de 5 a **480** minutos. Só OWNER/ADMIN alteram.
- [ ] A página busca a moeda em `/settings/company`, que ainda não existe; até lá mostra os preços em BRL.
- [ ] O banco aceita duração até 720 (`CHECK` da `00001`); a API limita a 480. Alinhar numa migration se a regra mudar.

## Agendamento online

- [x] Link público `/book/{slug}`, configurações, horários livres, proteção por IP e campo-armadilha.
- [x] Endereço próprio do link (escolher o slug).
- [ ] QR code do link para imprimir.
- [x] Selo "Marcado pelo link" na agenda.
- [x] Horário e folga por profissional.
- [ ] Serviços que não aparecem no link (`services.bookable`).
- [x] Cliente cancela/remarca pelo próprio link (`/a/{token}`, assinado; vale até a hora do atendimento).
- [x] Lembretes de amanhã no painel: um toque abre o WhatsApp com a mensagem e o link do cliente.
- [ ] Lembrete automático (sem tocar): só com a API oficial do WhatsApp (Meta), que tem custo por conversa.
- [x] Aviso ao dono/profissional quando o cliente marca, cancela ou remarca (sino + push).

## Agenda

- [x] Histórico de atendimentos ao editar o cliente.
- [ ] Seletor de clientes da agenda carrega só os 100 mais recentes: trocar por busca na API (`/clients?q=`) ao digitar.
- [ ] Calendário com uma coluna por profissional (hoje há o filtro por profissional).
- [ ] Decidir se STAFF vê a agenda de todos ou só a própria (hoje vê e altera a de todos).
- [ ] **Configuração do dono:** permitir ou não que o profissional altere atendimentos de outros (regra na API,
  não só na tela). Hoje há só a pergunta de confirmação na agenda.
- [x] Corrigir os 2 erros antigos de `eslint` em `settings/`.

## Equipe

- [x] Convidar profissionais por link (ADMIN e STAFF), listar, mudar cargo, remover (desativa), revogar convite.
- [x] Aplicar o `max_staff` do plano ao convidar e ao aceitar.
- [x] Acesso revogado na hora ao remover; cargo novo vale na hora (`requireAuth` lê do banco).
- [x] STAFF não vê equipe, relatórios nem faturamento (no frontend; a API barra equipe).
- [x] Rotas de financeiro com `requireManager`; o painel não manda valores para o STAFF.
- [ ] O que o STAFF vê na agenda: só a própria ou a de todos (hoje: a de todos).
- [ ] Convite por email (hoje é por link), quando houver um serviço de envio.
- [ ] Uma pessoa em mais de uma barbearia (hoje uma conta = uma barbearia).
- [ ] Reativar um membro removido (hoje precisa de um email novo).

## Portar do Python

Referência: `git show python-backend-final:bizly-backend/app/api/<arquivo>.py`

- [x] Services (`/services`)
- [x] Appointments (`/appointments`), com profissional e conflito no banco
- [x] PDF da agenda (`/appointments/export/pdf`) e dos clientes
- [x] `PUT /settings/company` e as abas de configurações traduzidas
- [x] Conta e senha (`/settings/account`, `/settings/account/password`)
- [x] Settings (`/settings/company`, `/settings/hours`, `/settings/account`, `/settings/account/password`)
- [x] Expenses e incomes → uma rota só, `/transactions` (paginada, com filtro por tipo e período)
- [x] Dashboard (`/dashboard/stats`)
- [x] Analytics (`/analytics`)

## Financeiro

- [x] Lançamentos (entradas e despesas), painel com faturamento do dia e lucro do mês, página "Financeiro" com gráficos.
- [x] Comissão por profissional: percentual na Equipe (só o dono), relatório mensal no Financeiro, entra no lucro.
- [x] O barbeiro (STAFF) ver quanto ganhou de comissão no mês: página "Meus ganhos".
- [ ] Comissão por serviço (ex.: 50% no corte, 30% na química), se os barbeiros pedirem.
- [ ] Marcar comissão como paga / fechar o mês.
- [ ] Recurso `staff_reports` também nos gráficos por profissional (hoje só o relatório de comissões confere o plano).
- [ ] Entrada da categoria "Serviços" soma com os atendimentos concluídos: avisar na tela para não lançar duas vezes
  o mesmo atendimento, ou tirar essa categoria.
- [ ] Exportar o financeiro (PDF/CSV) para o contador.
- [ ] Busca sem acento ("lamina" achar "Lâminas"): extensão `unaccent` no Postgres, para clientes e lançamentos.
