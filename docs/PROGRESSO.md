# Progresso

O que mudou desde a tag `before-claude` (30/11/2026), mais recente primeiro. Cada entrada diz o que mudou e como foi
verificado. Detalhes de implementação ficam no `git log` / `git show`; decisões pendentes, em [REVISAR.md](REVISAR.md);
o estado atual, em [CONTEXTO.md](CONTEXTO.md).

## 04/12/2026 — Teste grátis volta para 14 dias

Conta nova: 14 dias no plano Equipe com até 50 agendamentos pelo link (era 60 dias e 300 no beta); textos da
landing, termos e README ajustados. Contas em teste mantêm a data. **Verificado:** go vet/test, chaves iguais.

## 04/12/2026 — Serviços, folgas e equipe legíveis no celular; vão no painel

Painel: a primeira linha da grade tem a altura do "próximo atendimento" (os números não descem mais por causa da
lista do dia). Janela de horários do profissional em duas abas: "Horário" (botão salvar fixo embaixo, só ativo com mudança) e
"Folgas e férias" (salva ao adicionar/remover); campos de data encolhem no celular.
Equipe: botões de cada membro quebram linha e a lixeira fica à direita. Lista de serviços: no celular o nome tem a linha toda (até 2 linhas) e duração/preço vão para baixo. Folgas: datas
lado a lado com rótulo, motivo e botão na largura toda. **Verificado:** tsc, eslint (tela não vista).

## 03/12/2026 — Lembretes, cliente remarca/cancela pelo link, senha pelo suporte, histórico

Cada agendamento tem um link do cliente (`/a/...`) para remarcar ou cancelar até a hora; o dono recebe aviso no sino.
No "Seu dia", "Lembretes de amanhã": um toque abre o WhatsApp com a mensagem e esse link. Sem e-mail, o admin gera em
`/admin` um link de senha de uso único (24 h) para mandar por WhatsApp; botão de suporte no rodapé e na página de senha.
Histórico ao editar o cliente e selo "Marcado pelo link" na agenda. Remarcar não gasta a cota do link.
**Verificado:** go vet, testes, tsc, eslint, build; ponta a ponta numa instância isolada: lembretes (profissional vê só
os dele), link adulterado ou de outra empresa dá 404, remarcar/cancelar (tela e API), cota, link de senha (derruba
sessões, uso único) e as telas no celular.

## 03/12/2026 — Botão "Novo lançamento" saía do quadro em celular estreito

No Financeiro, filtros e botão ficavam presos na mesma linha; agora o botão desce quando não cabe.
**Verificado:** build; varredura de todas as telas do painel em 320, 340 e 360 px sem nada passando da borda
(conta nova, sem muitos dados).

## 03/12/2026 — App instalado pede para ativar os avisos

Instalar não liga os avisos (o navegador só pede permissão depois de um toque). Abrindo o Bizly pelo ícone com os
avisos desligados, sobe uma janela "Falta um passo: ative os avisos" com um botão; "Agora não" volta no dia seguinte.
**Verificado:** tsc, eslint, build; 8 cenários no Edge com push real (aba do navegador sem janela, qualquer tela do
painel, adiar um dia, um toque ativa e a janela some).

## 03/12/2026 — Convite para instalar o app no celular

No "Seu dia", a partir da segunda visita, um cartão só: no celular sem o app, "Instale o Bizly e saiba na hora quando
um cliente marcar" (Android instala direto; iPhone mostra os passos ali mesmo); depois, ou no computador, "Ativar
avisos". "Agora não" esconde por 7 dias; na segunda vez, de vez naquele aparelho.
**Verificado:** tsc, eslint, build; 11 cenários no Playwright (Android, iPhone simulado e computador: primeira visita
sem cartão, instalar vira cartão de avisos, adiar 7 dias, sumir de vez).

## 03/12/2026 — Notificações de agendamento e Bizly como app

Cliente marcou pelo link: aparece no sino do cabeçalho (para o profissional marcado, o dono e os admins; tocar abre
a agenda no dia) e chega como aviso no celular/computador onde a pessoa ativou (Configurações → Conta → "Este
aparelho", cartão no "Seu dia" ou rodapé do sino). O painel instala como app (Android/computador com botão
"Instalar"; iPhone com o passo a passo, que é exigência da Apple para o aviso). Migration 00019.
**Verificado:** go vet/test (endpoint de push aceito/recusado, texto do aviso); 29 checagens de API (outra empresa não
vê, profissional só os seus, sem login 401, endpoint interno recusado, inscrição morta apagada); push real no Edge
(`notify.windows.com`) atualizando o sino em 1,3 s sem recarregar; prints no celular claro/escuro e iPhone simulado.

## 03/12/2026 — Preparação do beta com barbeiros

Teste grátis de 60 dias (testes em andamento também ganharam, migration 00017) e cota de 300 agendamentos pelo link no
teste; textos atualizados. Botão "Sugestão ou problema" no cabeçalho do painel: a mensagem vai com a tela em que a
pessoa estava (migration 00018, até 20 por dia) e aparece no admin. "Primeiros passos" no "Seu dia" do dono/admin:
serviços, equipe (ou "Trabalho sozinho"), ligar o link e o primeiro atendimento; some quando tudo está feito ou ao
ocultar. Configurações abre direto numa aba com `?tab=`.
**Verificado:** go vet/test; numa instância isolada com admin e 2FA: teste de 60 dias, primeiros passos, validações da
sugestão (vazia, longa, sem login, caminho inválido), leitura no admin só com o código; no navegador: primeiros passos,
"Ligar o link" abrindo a aba certa, envio da sugestão e a lista no admin.

## 03/12/2026 — Painel inicial vira "Seu dia"

Saudação com a data; próximo atendimento em destaque (horário, "em X min" ou "atendendo agora", cliente, serviço,
anotações do cliente, WhatsApp do cliente e ligar, botão Confirmar/Concluir); atendimentos que passaram sem status, com Concluído/Faltou;
linha do tempo de hoje com a linha do "agora" e os horários livres; prévia de amanhã; os números de antes embaixo.
"Meus"/"Equipe" quando há atendimentos dos dois; abre nos meus. A API manda `today` e `now` no fuso da empresa.
**Verificado:** go vet/test, tsc, eslint, build; um dia montado numa instância isolada, visto no computador (dono,
claro, "Meus" e "Equipe", marcando Concluído) e no celular (escuro), e como profissional.

## 03/12/2026 — Logo nova

Só o nome, em letras minúsculas redondas de traço grosso desenhadas em SVG (o dono pediu "simples e marcante tipo a
Odoo"), em petróleo com o pingo do i amarelo; no escuro, letras claras. Ícone da aba: o "b" num quadrado petróleo.
Sai o traço amarelo. Antes foi recusado um símbolo "b de relógio" (genérico, sem cara de marca).
**Verificado:** tsc, eslint, build; prints da landing, login e 404 nos temas claro e escuro, e o ícone em 16/32/56 px.

## 03/12/2026 — Link antigo redireciona; aviso de horário do profissional no painel

Trocar o endereço do link: o antigo leva ao novo por 30 dias, com aviso no topo ("este link é antigo e para de
funcionar em X dias"), e ninguém mais pode pegar o antigo nesse tempo (migration 00016). No painel, marcar fora do
horário, intervalo ou folga do profissional mostra um aviso com "Agendar mesmo assim" (não bloqueia).
**Verificado:** go vet/test, tsc, eslint, build; 12 cenários de endereço (redireciona, outra empresa não pega,
cadeia A→B→C, retomar o antigo) e 9 de horário (fora, intervalo, folga, dia sem trabalho, confirmar) numa instância
isolada; aviso e formulário vistos no Playwright.

## 03/12/2026 — Aviso de responsabilidade no PDF; link desligado quebrava a página

Termos de uso e privacidade: arquivos exportados ficam sob responsabilidade do negócio, e o Bizly não responde por
vazamento ou mau uso a partir deles. A janela de exportar PDF avisa o mesmo. Com o link desligado, a página pública
caía com "invalid currency code" (a API mandava moeda vazia): a API manda a moeda e a página cai em BRL se vier vazia.
**Verificado:** go vet/test, tsc, eslint, build; numa instância de teste, página com link desligado sem erro no
console e a janela de PDF com o aviso (Playwright).

## 03/12/2026 — Respostas da revisão (segunda leva)

Horário próprio e folgas por profissional (Equipe → Horários): o link de agendamento só oferece o que a pessoa
trabalha, sem o intervalo de almoço e sem os dias de folga. Dono escolhe o endereço do link (`/book/navalha`).
Benchmark de contas de teste (ver REVISAR). Prints do README refeitos com a paleta atual.
**Verificado:** go vet/test (formato do endereço); 18 checagens de ponta a ponta (endereço inválido/tomado/antigo,
horário com intervalo, folga some do link e dos dias, outra empresa não lê); tsc, eslint, chaves iguais.

## 03/12/2026 — Respostas da revisão (primeira leva)

Conta nova vem com horário seg–sex 9–18 e sáb 9–13 e teste no plano Equipe; agendamento até 480 min; link desligado
mostra o negócio e "indisponível" em vez de 404; .ics na confirmação; cliente do link achado por telefone + primeiro
nome; sessão renova com o uso; cota de PDF vira à meia-noite da empresa; cota online única no teste; código 2FA do
admin não repete nem depois de reiniciar; aba Configurações → Equipe (profissional exporta clientes? mexe na agenda
dos colegas?), valendo na API; "previsto para hoje" separa o que já passou ("aguardando definição"); aviso na
entrada "Serviços".
**Verificado:** go vet/test (testes novos: cota no fuso, primeiro nome, duração); 27 checagens de ponta a ponta numa
instância isolada; tsc, eslint, chaves iguais. Telas não vistas.

## 03/12/2026 — Página pública de agendamento refeita

Passo a passo no estilo Booksy/Fresha: serviço → profissional (pulado se só um atende) → dia e horário (semana com
dias sem vaga riscados, horários por Manhã/Tarde/Noite) → dados (com "lembrar neste aparelho"). Resumo à direita no
computador e sob o título no celular; confirmação com Google Agenda e WhatsApp. API: `GET /public/booking/{slug}/days`
(dias com vaga) e `timeZone` na página. Em Configurações → Link, o "Tudo certo" some depois de salvar.
**Verificado:** go vet/test, tsc, eslint, build; fluxo inteiro no Playwright no celular (claro) e computador (escuro).

## 03/12/2026 — Link de agendamento só liga com o mínimo

Ligar exige horário, serviço ativo e alguém que atende (400 `booking.needs_*`); com o link ligado, não dá para tirar
o último de cada (409 `booking.keep_*`). A aba mostra o que falta, com atalhos.
**Verificado:** go vet/test, tsc, eslint, build; 11 cenários de ponta a ponta (ligar sem cada item, remover o último
com o link ligado e desligado).

## 02/12/2026 — Página 404 própria; /admin igual a qualquer URL inexistente

404 com a cara do Bizly (horário 04:04 vazio na agenda); um botão, que vai ao painel se logado. `/admin` só existe
para admins (cabeçalho do `proxy.ts` + rewrite com `has` no `next.config`); textos do admin fora das páginas públicas.
**Verificado:** 6 tipos de visitante × `/admin` e `/admin-area`; HTML do `/admin` idêntico ao de `/zzzzz`.

## 02/12/2026 — URL do banco colada com aspas ou espaços

A API limpa aspas/espaços em volta e explica o erro sem mostrar a URL. **Verificado:** teste unitário.

## 02/12/2026 — Área de administrador com 2FA

`/admin`: números das assinaturas, empresas, edição de plano/status com motivo e histórico. Exige login, e-mail em
`ADMIN_EMAILS` e código TOTP; quem não passa recebe 404. Tudo auditado em `admin_audit`.
**Verificado:** go test (TOTP com vetores da RFC); 28 checagens de ataque de ponta a ponta.

## 02/12/2026 — Arrastar para fechar janelas no celular

`useSheetDrag`: arrastar para baixo fecha como "Cancelar". **Verificado:** tsc, eslint; gesto não testado em celular.

## 02/12/2026 — Clientes: anotações, ativos/inativos, telefone repetido

Anotações aparecem nos detalhes do agendamento; filtro de status; telefone repetido pede confirmação (409
`client.phone_exists`). **Verificado:** 13 checagens de ponta a ponta.

## 02/12/2026 — Paginação nova e PDF em preto e cinza

Páginas numeradas no computador, Anterior/Próxima e seletor no celular. **Verificado:** tsc, eslint, go test.

## 02/12/2026 — Agenda refeita

Grade por dias ou por profissionais no computador, resumo da semana com ocupação, lista do dia com horários livres no
celular, atendimentos curtos visíveis, pílula de troca de dia, detalhes do agendamento reorganizados.
**Verificado:** build; prints com 32 atendimentos em 3 colunas e no celular.

## 02/12/2026 — Logo, termos de uso e privacidade

Marca "Bizly" com sublinhado e check; favicon. `/terms` e `/privacy` com texto em pt-BR e en (LGPD).
**Verificado:** build; prints claro e escuro.

## 01/12/2026 — Deploy: Neon + Render + Vercel, Oracle e túnel

Kits em `deploy/free/`, `deploy/oracle/` e `deploy/local-tunnel/`. A API cria o `bizly_app`, recusa subir com um
usuário que fura o RLS, aceita `PORT` e tem `/livez`; IP do visitante via `PROXY_SECRET`.
**Verificado:** go test; instância de teste; o deploy grátis foi ao ar em 02/12 (`/health` ok).

## 01/12/2026 — Landing, paleta, tema claro/escuro e README

Landing com fotos e demonstração, paleta petróleo/café, botão de tema sem piscar, vitrine de recursos, telas de conta
novas, preços em BRL (Solo 59,90, Equipe 119,90, Negócio 199,90), README para apresentar o projeto.
**Verificado:** build; prints claro, escuro e 500 px; cliques testados no Edge.

## 01/12/2026 — Segurança: sessões, cookie HttpOnly, limite de tentativas, argon2id

Sessões revogáveis (sair deste aparelho / dos outros), cookie `bizly_session` via rewrite `/api/*`, 429 por e-mail e
IP, argon2id da OWASP com rehash no login. **Verificado:** go test; 21 checagens direto na API e pelo Next.

## 01/12/2026 — Agendamento online, cota mensal e "pague pelo uso"

Link `/book/{slug}` para o cliente marcar sozinho, em todos os planos, com cota mensal (teste 50, Solo 200, Equipe
1.000, Negócio uso justo 5.000) e extra de 0,15 por agendamento nos planos pagos. Aba "Plano e uso" nas configurações.
**Verificado:** go test; 26 cenários do link e 19 de cota de ponta a ponta. Custo medido: ~3 ms por agendamento.

## 01/12/2026 — Configurações (negócio, conta, senha)

**Verificado:** 26 cenários de ponta a ponta.

## 01/12/2026 — PDFs de clientes e da agenda, com limites e fila

Período escolhido pelo usuário, limite por plano, teste grátis com os menores limites, cota diária, no máximo 2 PDFs
ao mesmo tempo. **Verificado:** benchmarks (~44 KB por linha); 32 + 12 cenários de ponta a ponta; PDFs abertos.

## 01/12/2026 — Comissões, "Meus ganhos" e quem está logado

Percentual por profissional gravado por trigger no banco; aba Comissões no Financeiro; o profissional vê só os
próprios ganhos; confirmação ao mexer no atendimento de um colega; nome, cargo e empresa no cabeçalho.
**Verificado:** 43 cenários de comissão de ponta a ponta.

## 01/12/2026 — Financeiro

Entradas e despesas, faturamento do dia e lucro do mês no painel, gráficos por mês. **Verificado:** 65 cenários.

## 30/11/2026 — Equipe, agenda, serviços, idiomas e planos

Convite por link e cargos; agenda com profissional e conflito barrado pelo banco; serviços; inglês e pt-BR; planos,
teste de 14 dias e só leitura quando vence (402). **Verificado:** go test e testes de ponta a ponta de cada um.

## 30/11/2026 — Tag `before-claude`

Commit `db110c5`, o último escrito à mão.
