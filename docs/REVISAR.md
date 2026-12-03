# Para revisar

Decisões que o Claude tomou sem confirmação do dono do projeto. Quando uma for decidida, apague a linha
(e, se mudar algo, vira tarefa no TODO). Mais recentes no topo de cada grupo.

## Agendamento online (link do cliente)

- Conta nova poderia já vir com horário padrão (seg–sex 9h–18h, sáb 9h–13h): tiraria um passo antes de ligar o link.
- A confirmação só tem "Adicionar ao Google Agenda" (sem `.ics` para Apple/Outlook).
- Link do WhatsApp: números de 10–11 dígitos ganham o 55 na frente quando a moeda é BRL.
- A página avança sozinha ao escolher serviço, profissional e horário.
- A página pública não diz ao cliente por que o link está fora do ar (de propósito).
- Dois clientes com o mesmo telefone: o agendamento vai para o mais antigo.
- Cota por mês do calendário também no teste grátis; agendamentos online cancelados contam na cota.
- Endereço do link é o slug do cadastro; escolher um próprio fica para depois.
- Horário de funcionamento é da empresa, não de cada profissional (sem almoço/bloqueio por pessoa).

## Agenda

- A escolha de profissional não fica salva entre visitas; o "Livre" (celular) só aparece com um profissional escolhido.
- Todos os cargos veem e mexem na agenda de todos; para STAFF a tela só pede confirmação ao mexer na de um colega.
- Duração de agendamento de 5 a 720 min (serviços vão até 480).

## Financeiro, comissões e PDFs

- Comissão é percentual por profissional sobre o preço do atendimento; só o dono altera; entra como custo no lucro
  (lançar "Salários" com o mesmo valor conta duas vezes; a tela avisa).
- O "previsto" de comissão usa o percentual atual.
- Lançamento na categoria "Serviços" soma com os atendimentos concluídos (pode contar duas vezes).
- "Previsto para hoje" inclui horários que já passaram e não foram concluídos.
- PDFs: números dos limites (teste 31 dias/1.000 linhas/10 por dia; Solo 31/1.500/30, Equipe 93/4.000/60,
  Negócio 366/8.000/120), 2 PDFs simultâneos no servidor, cota diária em UTC (vira às 21h de Brasília).
- PDF em preto e cinza, sem opção de cor. Exportar clientes só para dono/admin.

## Conta, equipe e segurança

- Números do limite de tentativas (login 10 por e-mail e 30 por IP a cada 15 min; cadastro 10 por IP por hora).
- Sessão dura 7 dias mesmo com uso (sem renovação).
- "Lembrar de mim" vem marcado por padrão.
- Admin: o último código 2FA usado fica em memória (reiniciar a API libera reusar o código do mesmo minuto);
  a receita mensal do admin soma só preços em BRL.
- Uma conta pertence a uma empresa só; convite por link (sem e-mail).
- Teste grátis no plano Negócio (tudo liberado); carência de 7 dias para pagamento atrasado.

## Deploy

- Conferir no Neon (tabela `sessions`) se o IP gravado é o do visitante, não o da Vercel/Render.
- Região Virginia no Render (não há Brasil). Vercel Hobby é só para demonstração (proíbe uso comercial).
- Backups do kit da Oracle ficam na mesma máquina.
- Configurar `SUPPORT_CONTACT` na Vercel (contato que aparece nos termos).

## Textos e visual

- Termos e privacidade não são texto de advogado; compromissos assumidos: aviso de 30 dias para mudar preço,
  exclusão em até 30 dias, resposta LGPD em até 15 dias, avisar a ANPD em incidente.
- Textos da landing ("nada é apagado; a conta fica só para consulta", "sem cartão").
- Prints do README e de `docs/screenshots/` mostram a paleta antiga.
- O README cita a conversa com um barbeiro e o estudo de custos.
- Logo é proposta inicial.
- Idioma sem prefixo na URL (para SEO em vários idiomas, talvez `/pt-BR/...` depois); pt-PT cai em pt-BR.
