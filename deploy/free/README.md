# Deploy grátis: Neon + Render + Vercel

O Bizly fica no ar sem servidor próprio e sem cartão:

| Parte | Onde | Plano |
|---|---|---|
| Banco (Postgres 17) | [Neon](https://neon.com) | Free |
| API (Go) | [Render](https://render.com) | Free |
| Site (Next.js) | [Vercel](https://vercel.com) | Hobby |

**Limites que você precisa saber:**

- A API do Render **dorme depois de ~15 min sem visitas**. A primeira visita depois disso demora de 30 a 60 s.
  O passo 6 evita isso.
- O banco do Neon também dorme quando ninguém usa, mas acorda em menos de 1 s. O plano grátis tem pouco
  espaço, o que é suficiente para começar.
- **A Vercel Hobby não permite uso comercial.** Serve para demonstrar. Antes do primeiro cliente pagante,
  troque o site para a Netlify ou leve tudo para uma VPS com o kit [deploy/oracle](../oracle/README.md).
- Os limites dos planos grátis mudam com o tempo. Confira na hora de criar as contas.

Todas as contas podem ser criadas com o login do GitHub.

## 1. Banco no Neon

1. Crie um projeto chamado `bizly`, com **Postgres 17** e região **AWS US East 1 (N. Virginia)**.
   A região precisa ser a mesma do Render (passo 2).
2. Em **Connect**, **desligue "Connection pooling"**, escolha o formato **Connection string** (não "psql") e copie.
   Ela começa com `postgresql://neondb_owner:...`. Guarde só a URL, sem `psql` e sem aspas, para o passo 2.

Não precisa criar tabela nem usuário. Quando a API sobe, ela roda as migrações e cria sozinha o usuário
`bizly_app`, que é o usuário sujeito ao RLS. Se esse usuário puder ignorar o RLS, a API se recusa a subir.

## 2. API no Render

1. **New → Blueprint** → escolha o repositório. O Render lê o [render.yaml](../../render.yaml) da raiz.
2. Ele pede só `OWNER_DATABASE_URL`: cole a string do Neon. As outras chaves (`JWT_SECRET`, `DB_APP_PASSWORD`,
   `PROXY_SECRET`) são geradas por ele.
3. Espere o deploy, que leva alguns minutos na primeira vez. Abra
   `https://bizly-api.onrender.com/health`. Tem que aparecer `{"database":"ok","status":"ok"}`.
4. Em **Environment**, copie o valor de `PROXY_SECRET`. Ele vai para a Vercel no passo 4.
5. Avisos no celular (opcional, mas o beta usa): no seu computador, dentro de `bizly-api`, rode
   `go run ./cmd/vapid-keys` e cole as duas linhas em **Environment** (`VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY`).
   A privada fica só no Render. Sem elas, o sino do painel funciona, mas o celular não recebe aviso. Trocar as
   chaves depois obriga cada pessoa a ativar os avisos de novo.

Se o Blueprint pedir cartão, crie pelo caminho manual: **New → Web Service**, com Language **Docker**,
Root Directory `bizly-api`, Instance **Free**, região **Virginia** e Health Check Path `/livez`. As variáveis
são as do `render.yaml`. Gere `JWT_SECRET`, `DB_APP_PASSWORD` e `PROXY_SECRET` com
`openssl rand -hex 32`, ou com qualquer gerador de 64 caracteres.

## 3. Conferir o endereço da API

Se o Render deu um endereço diferente de `https://bizly-api.onrender.com`, troque o `dest` em
[bizly-frontend/vercel.json](../../bizly-frontend/vercel.json) e faça commit e push.

## 4. Site na Vercel

1. **Add New → Project** → importe o repositório.
2. Em **Root Directory**, escolha `bizly-frontend`. O framework Next.js é detectado sozinho.
3. Crie as **Environment Variables**:
   - `API_URL` = `https://bizly-api.onrender.com`, usado pela landing para ler os preços;
   - `ORIGIN_SECRET` = o `PROXY_SECRET` copiado do Render.
   - `NEXT_PUBLIC_SUPPORT_WHATSAPP` = seu WhatsApp de suporte, só dígitos com 55 (ex.: `5511999998888`). Aparece no
     rodapé, nas sugestões e em "Esqueci a senha". Sem ele o botão some. Mudou o número: faça um novo deploy.
4. Clique em **Deploy**. O site fica em `https://<projeto>.vercel.app`.

**Como funciona:** o navegador só fala com a Vercel. As chamadas `/api/*` são repassadas para o Render pelo
[vercel.json](../../bizly-frontend/vercel.json). Assim o cookie de sessão continua no mesmo domínio do site.
No caminho, a Vercel acrescenta o cabeçalho secreto. Com ele a API sabe que o IP informado veio da Vercel,
e os limites de tentativas (login, cadastro, agendamento) contam por visitante. Sem esse cabeçalho, a API
ignora o IP informado. Por isso ninguém consegue burlar os limites chamando o Render direto.

## 5. Testar

1. Abra o site, crie uma conta e marque um horário.
2. Confira se o IP está sendo lido certo. No Neon, abra **SQL Editor** e rode:
   ```sql
   SELECT ip, created_at FROM sessions ORDER BY created_at DESC LIMIT 3;
   ```
   O `ip` tem que ser o seu. Para comparar, pesquise "qual é meu ip" no Google.
   Se aparecer um IP interno (`10.x`) ou da Vercel, os limites estão contando todo mundo como uma pessoa só.
   Nesse caso, avise para ajustar.

## 6. Opcional: não deixar a API dormir

Crie uma conta no [cron-job.org](https://cron-job.org), que é grátis, e programe um `GET` a cada 10 minutos
para `https://bizly-api.onrender.com/livez`. As 750 h/mês do plano grátis do Render cobrem um serviço ligado
o mês todo.

Use `/livez`, não `/health`: o `/health` consulta o banco, mantém o Neon acordado o tempo todo e gasta as
horas grátis dele.

## Atualizar

É só dar push na `main`. O Render e a Vercel fazem o deploy sozinhos, e as migrações rodam quando a API sobe.
