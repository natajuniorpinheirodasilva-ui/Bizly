# Bizly

**Agenda, clientes, caixa e comissões para negócios que trabalham com hora marcada.**
O cliente marca sozinho por um link, e o horário cai direto na agenda do dono.

![Landing page do Bizly](docs/screenshots/landing.png)

---

## Para quem é

Pequenos negócios de serviço com horário marcado, de **1 a 10 profissionais**: barbearia, salão, manicure,
estética, tatuagem, pilates, fisioterapia, consultório. Hoje a maioria organiza tudo em caderno, WhatsApp e
planilha: o dono não sabe quanto ganhou no mês, quanto deve de comissão nem quais horários estão livres sem
abrir três lugares diferentes.

O Bizly junta a **agenda** com o **dinheiro**: a mesma tela que mostra os horários mostra quanto entrou, quanto
saiu e quanto cada profissional tem a receber.

**Validação até agora:** conversa com um dono de barbearia, que disse que pagaria **R$ 80/mês** pela agenda e
**até R$ 150** com o link de agendamento e lembrete no WhatsApp. A próxima etapa é conversar com mais donos e
colocar os primeiros negócios para usar.

---

## O que já funciona

O MVP está pronto para demonstração e uso real em teste grátis.

| Área | O que faz |
|---|---|
| **Agenda** | Visão de dia e semana, uma coluna por profissional. O banco não deixa marcar dois clientes no mesmo horário com o mesmo profissional. Status: agendado, confirmado, concluído, cancelado, faltou. |
| **Link de agendamento** | Página pública (`/book/nome-do-negocio`) onde o cliente escolhe serviço, profissional (ou "qualquer um") e horário pelo celular, sem baixar app. Só mostra horários que cabem na duração do serviço e no horário de funcionamento. |
| **Clientes** | Cadastro com telefone, e-mail e observações, com busca e paginação. |
| **Serviços** | Preço e duração de cada serviço; serviço já usado é desativado, nunca apagado. |
| **Financeiro** | Entradas e despesas, lucro e margem do período, gráficos de 3, 6 ou 12 meses, despesas programadas para meses futuros. Faturamento conta só atendimento concluído; o resto aparece como "previsto". |
| **Comissões** | Percentual por profissional, gravado em cada atendimento concluído. O dono vê o relatório de todos; cada profissional vê só "Meus ganhos". |
| **Equipe e permissões** | Convite por link. Três papéis: dono, administrador e profissional. O profissional não vê faturamento, relatórios nem equipe. |
| **Relatórios em PDF** | Agenda e lista de clientes do período escolhido, com limites por plano. |
| **Configurações** | Dados do negócio, horário de funcionamento, moeda e fuso, conta, senha, plano e uso. |
| **Idiomas e tema** | Português e inglês; tema claro, escuro ou igual ao aparelho. |

<table>
  <tr>
    <td width="68%"><img src="docs/screenshots/agenda.png" alt="Agenda da semana com três profissionais"></td>
    <td width="32%"><img src="docs/screenshots/agendamento-online.png" alt="Página de agendamento no celular"></td>
  </tr>
  <tr>
    <td>Agenda da semana (dados de demonstração)</td>
    <td>Página de agendamento do cliente</td>
  </tr>
</table>

![Financeiro com lucro, faturamento e gráficos](docs/screenshots/financeiro.png)

---

## Planos

Preço fixo por mês. O que muda entre os planos é o tamanho da equipe e quantos agendamentos chegam pelo link.

| | **Solo** | **Equipe** | **Negócio** |
|---|---|---|---|
| Preço | **R$ 59,90**/mês | **R$ 119,90**/mês | **R$ 199,90**/mês |
| Profissionais | 1 | até 10 | sem limite |
| Agendamentos pelo link, por mês | 200 | 1.000 | sem limite |
| Comissões por profissional | — | ✓ | ✓ |
| Período de cada PDF | até 1 mês | até 3 meses | até 1 ano |
| Agenda, clientes, serviços e financeiro | ✓ | ✓ | ✓ |

- **Teste grátis de 60 dias** no plano Equipe durante o beta, sem cartão (até 300 agendamentos pelo link). Quando o teste acaba,
  nada é apagado: a conta fica só para consulta até escolher um plano.
- Passou da cota de agendamentos pelo link? O dono escolhe entre pagar **R$ 0,15 por agendamento extra** ou pausar o
  link até o mês virar. Agendamentos feitos no painel nunca contam.
- Os preços ficam no banco (`plan_prices`), por moeda. Hoje só BRL; USD, EUR e GBP já são suportados pelo sistema.

**Custo de operação:** API em Go e Postgres numa VPS de 4 GB (cerca de **R$ 54/mês**) devem aguentar centenas de negócios.
Medido: um agendamento online custa ~3 ms de CPU e ~3 KB no banco.

---

## Como é feito

| Parte | Tecnologia |
|---|---|
| API | **Go 1.27** com a biblioteca padrão (`net/http`), sem framework |
| Banco | **PostgreSQL 17**, migrations com goose embutidas no binário |
| Frontend | **Next.js 16** (App Router), React 19, TypeScript, Tailwind CSS 4, next-intl |
| Hospedagem | Uma máquina Linux: Caddy (HTTPS automático) → Next → API → Postgres |

**Segurança e isolamento entre empresas**

- **Row Level Security** no Postgres: cada consulta roda escopada a uma empresa, e o usuário de banco da API não
  tem como pular essa regra. Um erro no código não vaza dados de outro negócio.
- Senhas com **argon2id** (parâmetros da OWASP).
- Sessão em **cookie HttpOnly** (scripts da página não leem o token) e **revogável**: sair encerra o aparelho na
  hora, trocar a senha derruba os outros aparelhos, e existe "sair de todos os outros aparelhos".
- **Limite de tentativas** no login, no cadastro e no agendamento público.
- Permissões conferidas na API a cada requisição (o frontend só esconde botões).
- Dinheiro sempre em centavos inteiros; datas no fuso de cada empresa.

**Qualidade:** 52 testes automatizados na API (regras de negócio, cálculo de horários, isolamento entre empresas,
migrations), checagem de tipos e lint no frontend, e testes de ponta a ponta a cada mudança (registrados em
[docs/PROGRESSO.md](docs/PROGRESSO.md)).

---

## Estado e próximos passos

**Pronto:** tudo da seção "O que já funciona", landing page, preços e o kit de deploy.

**Falta para começar a cobrar:**

1. **Pagamento** (Asaas ou Stripe): sem isso, quem termina o teste não consegue assinar.
2. **Termos de uso e política de privacidade** (LGPD).
3. **Colocar no ar** numa VPS com domínio, backup diário e contato de suporte.

**Depois:**

- Lembrete automático no WhatsApp (API oficial da Meta, com cota por plano).
- Recuperação de senha por e-mail.
- Histórico do cliente na tela de clientes e busca de cliente ao agendar.
- Visual do painel no mesmo estilo da landing page.

---

## Rodar o projeto

Pré-requisitos: Go 1.27 e Node 22 ou mais novo. O Postgres de desenvolvimento sobe sozinho junto com a API.

```bash
# API (porta 8080)
cd bizly-api
cp .env.example .env        # preencher as senhas e o JWT_SECRET
go run ./cmd/api

# Frontend (porta 3000), em outro terminal
cd bizly-frontend
npm install
npm run dev
```

Abrir <http://localhost:3000>.

- **Mostrar pela internet a partir do próprio PC** (grátis, sem conta): [deploy/local-tunnel](deploy/local-tunnel/README.md)
- **Colocar no ar grátis, sem servidor** (Neon + Render + Vercel): [deploy/free](deploy/free/README.md)
- **Colocar num servidor Linux** com HTTPS e backup: [deploy/oracle](deploy/oracle/README.md)

---

## Área de administrador

Em `/admin` (sem link no site): números das assinaturas, lista de empresas, troca de plano/status/datas (com
motivo obrigatório) e histórico de ações. Para quem não é admin, `/admin` é igual a qualquer endereço que não existe
(mesma página 404, mesmo status), e a API também responde "não encontrado".

Para entrar é preciso **as três coisas**: estar logado no Bizly com uma conta cujo e-mail está em `ADMIN_EMAILS`,
e o **código de 6 dígitos** de um app autenticador (Google Authenticator, 1Password, Authy...).

**Configurar (uma vez):**

1. Gere o segredo do código, no PC, na pasta `bizly-api`:

   ```bash
   go run ./cmd/admin-totp seu@email.com
   ```

   Ele mostra uma linha `ADMIN_TOTP_SECRET=...` e um link `otpauth://...`.
2. No celular, abra o app autenticador → adicionar conta → **digitar chave** e cole o segredo
   (ou abra o link `otpauth://` no celular). Vai aparecer "Bizly admin" com um código que muda a cada 30 s.
3. Coloque as duas variáveis no servidor da API (no Render: serviço → **Environment**; rodando no PC: em
   `bizly-api/.env`):

   ```
   ADMIN_EMAILS=seu@email.com
   ADMIN_TOTP_SECRET=o-segredo-gerado
   ```

   `ADMIN_EMAILS` aceita vários e-mails separados por vírgula. Reinicie a API: o log mostra `admin area on`.
4. **Nunca** coloque o segredo no git, em print ou em mensagem. Quem tiver o segredo e a sua senha entra.

**Entrar:** faça login normal no Bizly com esse e-mail, abra `https://seu-site/admin` e digite o código do app.
O acesso de admin dura 30 minutos (depois pede o código de novo) e acaba se você sair da conta.

**Perdeu o celular?** Gere um segredo novo (passo 1), troque `ADMIN_TOTP_SECRET` no servidor e reinicie:
o segredo antigo para de funcionar na hora.

---

## Estrutura do repositório

```
Bizly/
├── bizly-api/              API em Go
│   ├── cmd/api/            ponto de entrada
│   ├── internal/httpapi/   rotas, regras de negócio, permissões, PDFs
│   ├── internal/database/  migrations, conexão, transações por empresa (RLS)
│   ├── internal/auth/      senhas e tokens
│   └── db/migrations/      esquema do banco e políticas de RLS
├── bizly-frontend/         Next.js
│   ├── src/app/            páginas (landing, login, painel, agendamento público)
│   ├── src/components/     componentes
│   └── messages/           textos em português e inglês
├── deploy/                 scripts de deploy e de demonstração
└── docs/                   decisões, histórico e prints
```

## Documentação

- [docs/CONTEXTO.md](docs/CONTEXTO.md): decisões de produto e regras de negócio
- [docs/PROGRESSO.md](docs/PROGRESSO.md): histórico curto de cada mudança e como foi verificada
- [docs/REVISAR.md](docs/REVISAR.md): decisões tomadas sem confirmação, à espera de revisão
- [bizly-api/TODO.md](bizly-api/TODO.md): tarefas abertas
