# Demo pela internet a partir do seu PC (Cloudflare Tunnel)

Grátis, sem conta, sem cartão. O Bizly roda no seu PC e a Cloudflare dá um endereço HTTPS público
(`https://algo-aleatorio.trycloudflare.com`). Funciona enquanto o PC e o script estiverem ligados.

## Antes (uma vez por PC)

- Go, Node e o repositório atualizado (`git pull`).
- `bizly-api\.env` existe (se não, copie `bizly-api\.env.example` para `.env` e preencha as senhas).

## Subir

Na pasta do repositório, no PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\local-tunnel\start-demo.ps1
```

O script:

1. instala o `cloudflared` pelo winget, se faltar;
2. sobe a API numa janela "Bizly API" (ou usa a que já estiver rodando na 8080);
3. compila o frontend e sobe na porta **3100** numa janela "Bizly web" (não mexe no `next dev` da 3000);
4. abre o túnel. Procure a linha com **`https://...trycloudflare.com`**: é o link para mandar.

## Parar

`Ctrl+C` na janela do script fecha o túnel. Feche as janelas "Bizly API" e "Bizly web" para parar o resto.

## Bom saber

- **O link muda** toda vez que o túnel abre. Abra uns minutos antes da apresentação e mande o link novo.
- Quem tiver o link pode criar conta (teste grátis de 14 dias). Os dados ficam no banco do seu PC
  (`bizly-api\.data`), junto com os seus.
- Se o PC dormir, o site cai. Deixe na tomada e desligue a suspensão durante a demo.
- O limite de tentativas por IP continua valendo: a Cloudflare manda o IP real de cada visitante.
