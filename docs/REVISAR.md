# Para revisar

Decisões que o Claude tomou sem confirmação do dono do projeto. Quando uma for decidida, apague a linha
(se mudar algo, vira tarefa). Mais recentes no topo de cada grupo.

## Lembretes e link do cliente (03/12)

- O cliente cancela ou remarca pelo link até a hora do atendimento (sem antecedência mínima).
- Remarcar cancela o horário antigo e cria outro com o mesmo cliente; não conta na cota do link.
- O link do cliente não é guardado: é assinado com o `JWT_SECRET`. Trocar o `JWT_SECRET` invalida todos os links.
- Lembretes: lista de amanhã no "Seu dia"; o profissional vê só os dele, dono/admin veem todos. Atendimento sem
  telefone aparece como "Sem telefone".
- Texto do lembrete: "Oi, {nome}! Passando para lembrar do seu horário amanhã ({dia}) às {hora} na {empresa}:
  {serviço} com {profissional}. Se precisar remarcar ou cancelar: {link}".
- Link de senha: 24 h, uso único, gerar outro apaga o anterior; trocar a senha desconecta a pessoa de todos os aparelhos.
- `NO_RATE_LIMITS=true` desliga os limites só em teste local (a API não sobe com ele em produção).

## Notificações (03/12)

- Quem recebe: o profissional marcado + dono e admins (de todos os agendamentos). Profissional não vê os dos colegas.
- Só o que o **cliente** faz pelo link gera notificação (marcar, cancelar, remarcar); o que a equipe faz no painel, não.
- Sino guarda 90 dias e mostra os 30 últimos; abrir o sino marca tudo como lido.
- Sair da conta desliga o aviso naquele aparelho; até 10 aparelhos por pessoa.
- App aberto pelo ícone com avisos desligados: janela pedindo para ativar em qualquer tela do painel; "Agora não"
  volta depois de 1 dia, sem limite de vezes.
- Cartão de instalar/ativar avisos no "Seu dia": só a partir da segunda visita (conta uma por sessão do navegador),
  abaixo dos primeiros passos (no celular fica fora da primeira tela enquanto eles existem); "Agora não" adia 7 dias,
  na segunda vez some de vez naquele aparelho.
- Contato dos avisos (`VAPID_SUBJECT`) padrão `mailto:suporte@bizly.app`: trocar por um e-mail seu.

## Painel "Seu dia" (03/12)

- Botões rápidos (Confirmar, Concluir, Faltou) só nos próprios atendimentos; o dono e o admin veem em todos.
- Horário livre só aparece em "Meus" (igual à agenda); "Atividade recente" saiu do painel.

## Beta (03/12)

- Cota do link no teste subiu de 50 para 300 (no teste inteiro de 60 dias), para o beta não travar.
- Sugestões: até 20 por pessoa por dia; também funciona em conta só leitura.
- Primeiros passos: só dono/admin; "Trabalho sozinho" e "Ocultar" ficam guardados no aparelho.

- Teste voltou para 14 dias (04/12, pedido do dono) e a cota do link no teste de 300 para 50, como antes do beta.
  Contas que já estão em teste mantêm a data de fim que tinham.

## Deploy

- Conferir no Neon (tabela `sessions`) se o IP gravado é o do visitante, não o da Vercel/Render.
- Backups do kit da Oracle ficam na mesma máquina (só importa ao ir para uma VPS).

## Já decidido (não perguntar de novo)

- **Mantidos como estão:** cancelados contam na cota online; a página de agendamento avança sozinha; 55 no WhatsApp
  com moeda BRL; a agenda abre na própria; comissão em % por profissional e previsto com o % atual; limites de
  tentativa de login/cadastro; "Lembrar de mim" marcado; carência de 7 dias; prazos dos termos/privacidade; README com
  a conversa e os custos; idioma sem prefixo na URL (mudar ao vender fora); "Livre" do celular só com um profissional
  escolhido; entrada do financeiro começa em "Venda de produtos"; link desligado mostra contato do negócio; testes
  antigos ficam no Negócio até acabar; sessão renova 1x por dia; só o dono altera permissões; sem permissão, o
  profissional não cria nem move atendimento para colegas; cliente do link = telefone + primeiro nome; folga só de
  dia inteiro; aviso de responsabilidade do PDF até um advogado ler os termos; contato de suporte genérico nos termos;
  logo só com o nome (estilo Odoo), petróleo com o pingo do i amarelo.
- **Mudados em 03/12:** endereço antigo do link redireciona por 30 dias com aviso; o painel avisa (sem bloquear) ao
  marcar fora do horário do profissional.
- **Para o produto final:** uma conta = uma empresa e convite por link servem para o MVP, mas repensar. Render
  (Virginia) + Vercel Hobby até o primeiro pagante; aí muda para VPS no Brasil.
- **Benchmark (03/12):** conta de teste com 14 dias de uso real ocupa ~110 KB; 1.000 testes ≈ 110 MB. Sem apagar
  contas de teste por enquanto; rever se o banco passar da metade do plano.
