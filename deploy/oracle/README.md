# Deploy grátis na Oracle Cloud (Always Free)

Tudo numa máquina só: **Caddy** (HTTPS) → **Next** (porta 3000) → **API Go** (porta 8080) → **Postgres 17**.
Só o Caddy fica exposto na internet; o resto escuta em `127.0.0.1`.

```
internet ──443──> Caddy ──> Next :3000 ──/api/*──> API :8080 ──> Postgres :5432
```

Arquivos desta pasta:

| Arquivo | Para quê |
|---|---|
| `setup.sh` | Instala tudo e sobe o sistema (rodar uma vez; pode repetir sem perder dados) |
| `update.sh` | Puxa a `main`, faz backup, recompila e reinicia |
| `build.sh` | Compila a API e o Next (usado pelos dois acima) |
| `backup.sh` | Backup diário do banco às 03:30, guarda 14 dias |
| `*.service`, `*.timer` | Serviços do systemd |
| `Caddyfile` | HTTPS e proxy |

---

## 1. Criar a conta

1. Crie a conta em <https://www.oracle.com/cloud/free/>. Pedem cartão só para verificar; o plano Always Free não cobra.
2. **Região (home region):** escolha **Brazil East (São Paulo)** ou **Brazil Southeast (Vinhedo)**. Não dá para trocar depois.

## 2. Criar a máquina

1. Menu ☰ → **Compute → Instances → Create instance**.
2. **Image:** *Change image* → **Canonical Ubuntu 24.04**.
3. **Shape:** *Change shape* → **Ampere** → `VM.Standard.A1.Flex` com **2 OCPU e 12 GB** de memória
   (o grátis vai até 4 OCPU e 24 GB no total).
4. **SSH keys:** *Generate a key pair for me* → **Save private key**. Guarde o arquivo `.key`: sem ele não entra na máquina.
5. **Create**. Quando ficar *Running*, copie o **Public IP address**.

> "Out of capacity" ao criar? Falta máquina ARM na região naquele momento. Tente outro *Availability domain*
> ou de novo mais tarde.

## 3. Abrir as portas 80 e 443

Na página da instância → **Subnet** (link) → **Security Lists** → a lista padrão → **Add Ingress Rules**:

| Source CIDR | IP Protocol | Destination port |
|---|---|---|
| `0.0.0.0/0` | TCP | `80` |
| `0.0.0.0/0` | TCP | `443` |

(O firewall de dentro do Ubuntu o `setup.sh` abre sozinho.)

## 4. Entrar na máquina

No PowerShell do Windows (troque o caminho da chave e o IP):

```powershell
icacls C:\caminho\ssh-key.key /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i C:\caminho\ssh-key.key ubuntu@IP_DA_MAQUINA
```

## 5. Baixar o código

Na máquina:

```bash
sudo useradd --system --create-home --home-dir /opt/bizly --shell /bin/bash bizly
sudo -u bizly ssh-keygen -t ed25519 -N "" -f /opt/bizly/.ssh/id_ed25519
sudo cat /opt/bizly/.ssh/id_ed25519.pub
```

Copie a linha que apareceu e cadastre no GitHub: repositório → **Settings → Deploy keys → Add deploy key**
(deixe **sem** "Allow write access"). Depois:

```bash
sudo -u bizly ssh -o StrictHostKeyChecking=accept-new -T git@github.com   # responde "successfully authenticated"
sudo -u bizly git clone git@github.com:SEU_USUARIO/Bizly.git /opt/bizly/app
```

## 6. Escolher o endereço

Sem comprar domínio: use **`IP.sslip.io`**, que aponta para o seu IP sozinho e aceita HTTPS.
Ex.: IP `150.230.10.20` → endereço `150.230.10.20.sslip.io`.

Com domínio próprio: crie um registro **A** apontando para o IP e use esse nome.

## 7. Instalar e subir

```bash
sudo bash /opt/bizly/app/deploy/oracle/setup.sh 150.230.10.20.sslip.io
```

Leva uns 5 a 10 minutos (instala Postgres, Go, Node e Caddy e compila tudo). No fim, abra
`https://150.230.10.20.sslip.io`. O primeiro acesso pode demorar alguns segundos enquanto sai o certificado.

As senhas do banco e o segredo dos tokens são gerados sozinhos em `/etc/bizly/api.env` (só o root lê).

---

## Atualizar depois de um push

```bash
sudo bash /opt/bizly/app/deploy/oracle/update.sh
```

Faz um backup, puxa a `main`, recompila e reinicia. Migrations novas rodam quando a API sobe.

## Ver se está tudo bem

```bash
systemctl status bizly-api bizly-web caddy postgresql
journalctl -u bizly-api -f        # logs da API (Ctrl+C para sair)
journalctl -u bizly-web -f        # logs do Next
```

## Backups

- Ficam em `/var/backups/bizly/` (um por dia, 14 dias). Rodar um agora: `sudo systemctl start bizly-backup`.
- **Estão na mesma máquina**: se ela sumir, eles somem junto. De vez em quando, baixe o mais recente para o seu PC.
  Na máquina:

  ```bash
  sudo sh -c 'cp "$(ls -t /var/backups/bizly/*.dump | head -1)" /tmp/bizly.dump && chmod 644 /tmp/bizly.dump'
  ```

  No PowerShell do seu PC (depois apague o `/tmp/bizly.dump` da máquina):

  ```powershell
  scp -i C:\caminho\ssh-key.key ubuntu@IP:/tmp/bizly.dump .
  ```

- Restaurar (apaga o que está no banco e põe o backup):

  ```bash
  sudo systemctl stop bizly-api
  sudo -u postgres pg_restore --clean --if-exists -d bizly /var/backups/bizly/ARQUIVO.dump
  sudo systemctl start bizly-api
  ```

## Problemas comuns

| Sintoma | O que ver |
|---|---|
| Site não abre / certificado falha | Portas 80 e 443 da etapa 3; `journalctl -u caddy -n 50` |
| "502" no navegador | `journalctl -u bizly-web -n 50` e `journalctl -u bizly-api -n 50` |
| API não sobe | `/etc/bizly/api.env` existe? `systemctl status postgresql` |

## Bom saber

- A Oracle pode **recuperar máquinas Always Free paradas** (CPU quase zero por uma semana). Com uso de verdade isso
  não acontece; para garantir, dá para converter a conta para *Pay As You Go*: continua sem cobrar dentro dos
  limites grátis.
- O cookie de sessão sai com `Secure` (só HTTPS) porque a API roda com `APP_ENV=production`.
- O Caddy sobrescreve o `X-Forwarded-For` com o IP real, então os limites por IP (login, cadastro, agendamento
  online) contam cada visitante separado.
