# Bizly — instruções para o Claude

Antes de começar, leia [docs/CONTEXTO.md](docs/CONTEXTO.md) (decisões, padrões, pegadinhas e onde paramos)
e [bizly-api/TODO.md](bizly-api/TODO.md).

## Como trabalhar comigo

- O objetivo agora é colocar o SaaS à venda logo. **Você escreve o código**: implemente cada recurso de ponta a ponta
  (API, frontend e testes) e verifique antes de dizer que está pronto (`go vet`, testes, teste de ponta a ponta quando fizer sentido).
  Até o commit da tag `before-claude` o código foi escrito à mão, enquanto eu aprendia Go.
- Siga os padrões de código descritos em [docs/CONTEXTO.md](docs/CONTEXTO.md).
- **Ao terminar cada mudança**, mantenha a documentação útil para quem chega depois (você numa sessão nova, ou outra pessoa):
  - [docs/PROGRESSO.md](docs/PROGRESSO.md): entrada curta no topo, com data, o que mudou (2 a 4 linhas) e como foi verificado.
    Sem hash de commit e sem detalhe de implementação (isso está no `git show`).
  - [docs/REVISAR.md](docs/REVISAR.md): toda decisão tomada sem minha confirmação. Apague a linha quando eu decidir.
  - [docs/CONTEXTO.md](docs/CONTEXTO.md): "Onde paramos", regras novas e pegadinhas que custaram tempo. Corte o que ficou velho.
  - TODO quando mudar.
  Se alguma dessas regras de documentação estiver atrapalhando mais do que ajuda, pode mudar (e me diga).
- Cuidado redobrado com isolamento entre empresas (RLS), autenticação e pagamentos.
- Explicações em português e curtas. Comentários no código em inglês e curtos.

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
