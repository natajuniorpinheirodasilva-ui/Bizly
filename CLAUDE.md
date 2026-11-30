# Bizly — instruções para o Claude

Antes de começar, leia [docs/CONTEXTO.md](docs/CONTEXTO.md) (decisões, estado e onde paramos)
e [bizly-api/TODO.md](bizly-api/TODO.md).

## Como trabalhar comigo

- Estou aprendendo Go reescrevendo o backend (`bizly-api/`). **Eu escrevo o código.**
  Me guie passo a passo, explicando cada conceito de Go com calma, sem escrever a solução por mim.
  Só escreva o código quando eu pedir explicitamente.
- Explicações em português. Comentários no código em inglês e curtos.
- Revise olhando o arquivo salvo no disco antes de responder. Se não achar a mudança, pergunte se salvei.

## Git

- **Nunca** mencione IA nos commits: nada de `Co-Authored-By`, "Generated with" ou parecido.
- Commit e push só quando eu pedir. Depois do push, confirme com `git fetch` + `git status -sb`
  que o GitHub foi atualizado e mostre o hash enviado. Nunca diga "dei push" sem conferir.
- Trabalho em dois PCs (casa e estágio): no começo da sessão, rode `git fetch` e veja se há algo para puxar.
- Dependência nova (`go get`): `go.mod` e `go.sum` vão no mesmo commit do código que usa ela.

## Rodar e testar

- Antes de subir a API ou rodar teste de ponta a ponta, veja se as portas 8080 (API) e 5433 (Postgres)
  estão ocupadas. Se estiverem, provavelmente é um `go run` meu: não desligue sem perguntar.
- Não há compilador C na máquina: não use `-race` nem dependências com cgo.
