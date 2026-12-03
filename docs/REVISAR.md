# Para revisar

Decisões que o Claude tomou sem confirmação do dono do projeto. Quando uma for decidida, apague a linha
(e, se mudar algo, vai para "Respostas" até ser implementado). Mais recentes no topo de cada grupo.

## Respostas (03/12) — a fazer

O dono já decidiu; falta implementar (API e tela). Apague cada linha quando estiver feita.

Todas implementadas em 03/12.


Mantidos como estão (decidido): cancelados contam na cota online, a página avança sozinha, 55 no WhatsApp com
moeda BRL, a agenda sempre abre na própria, comissão em % por profissional e previsto com o % atual, limites de
tentativa de login/cadastro, "Lembrar de mim" marcado, carência de 7 dias, prazos dos termos/privacidade, README
com a conversa e os custos, idioma sem prefixo na URL (fazer quando vender fora), "Livre" do celular só com um profissional escolhido. Uma conta = uma empresa e convite
por link servem para o MVP, mas **repensar no produto final**. Render (Virginia) + Vercel Hobby até o primeiro
pagante; aí muda para VPS no Brasil.

## Decisões novas (03/12, sem confirmação)

- Entrada no financeiro vem com "Venda de produtos" selecionado (antes "Serviços", que conta em dobro com a agenda).
- Link desligado mostra também telefone e endereço do negócio, para o cliente conseguir falar com ele.
- Contas que já estavam em teste continuam no plano Negócio até o teste acabar; só as novas começam no Equipe.
- Agendamento online: mesmo telefone só vale como o mesmo cliente com o mesmo primeiro nome (sem acento).
- A sessão renova no máximo uma vez por dia, só para o navegador (cookie); scripts com Bearer não renovam.
- Permissões da equipe ficam numa aba nova "Equipe" em Configurações; administradores veem, só o dono altera.
- Com "mexer na agenda dos colegas" desligado, o profissional também não cria nem move atendimento para outro.

- **Benchmark (03/12):** 100 contas de teste com 14 dias de uso real (5 serviços, 40 clientes, ~110 agendamentos,
  10 lançamentos) ocupam ~11 MB (~110 KB cada); cadastro abandonado, poucos KB. 1.000 testes ativos ≈ 110 MB.
  **Não pesa:** sem apagar contas de teste por enquanto e a landing continua com "nada é apagado". Rever se o banco
  passar da metade do plano.
- Horário próprio do profissional: dias sem horário são folga; folga é sempre de dias inteiros. Agendamento feito
  no painel não é bloqueado por esses horários (só o link de agendamento respeita).
- Trocar o endereço do link faz o antigo parar na hora (sem redirecionamento).

- Aviso de PDF: termos dizem que o Bizly não responde por vazamento ou mau uso de arquivos exportados, nem por
  exportações de quem o dono deu acesso. Não é texto de advogado (a LGPD ainda pode responsabilizar o operador).

## Deploy

- Conferir no Neon (tabela `sessions`) se o IP gravado é o do visitante, não o da Vercel/Render.
- Backups do kit da Oracle ficam na mesma máquina.
- Configurar `SUPPORT_CONTACT` na Vercel (contato que aparece nos termos).

## Textos e visual

- Logo é proposta inicial.
