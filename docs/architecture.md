# Arquitetura

## Módulos

1. **Aplicação web** (`apps/web`) — Next.js 16 App Router, TypeScript e Tailwind 4.
   Usa Supabase Auth com cookies via `@supabase/ssr`, consulta dados sob RLS e chama RPCs para
   operações controladas. `proxy.ts` e `lib/access.ts` participam do controle de acesso.
   Inclui fila, cadastro manual por identificação ou foto, revisão, relatórios, configurações
   e visualização pública de veículos.
2. **Domínio compartilhado** (`packages/shared`) — funções de placa, chassi, associação,
   datas e relatórios; também contém o motor de OCR. `.` é a entrada segura para browser;
   `./node` inclui módulos Node/nativos e `./ocr` expõe o motor. A web não deve importar os
   dois últimos. O `dist/` é consumido diretamente e deve ser compilado antes dos demais pacotes.
3. **Banco** (`supabase/migrations`) — Postgres com RLS, índices e RPCs. Transições e operações
   controladas são implementadas em funções `SECURITY DEFINER`; alterações de status, eventos e
   outbox são atômicos. Fotos ficam em Supabase Storage; o banco guarda referências aos objetos.
4. **Worker** (`apps/whatsapp-worker`) — processo Node persistente para ingestão, outbox,
   processamento de OCR e interpretação de mensagens. Baileys é carregado dinamicamente em modo
   real; o simulador usa a mesma ingestão. Não é uma função serverless.
5. **Serviço OCR** (`apps/ocr-service`) — alternativa HTTP ao motor interno, com contrato
   `POST /ocr/plate`. O worker também expõe `GET /health` independente do simulador.
6. **Relatórios** — funções puras em `packages/shared/src/reports.ts` usadas pela web e pelas
   exportações CSV/PDF.

## Ingestão e interpretação

A mensagem é registrada em `whatsapp_messages` com chave idempotente. O processamento seguinte
varia com `MESSAGE_INTERPRETATION_ENABLED`:

- **Interpretação desligada:** `ingest.ts` usa as regras de `associateMessages` e pode agendar
  OCR. A associação considera citação, identidade e janela de tempo conforme os dados disponíveis.
- **Interpretação ligada:** a inserção de mensagem de texto ou imagem elegível enfileira uma tarefa
  em `message_interpretation_jobs`. O worker interpreta primeiro o texto e o contexto do grupo;
  só envia a foto ao modelo quando a identificação retornada do texto não é suficiente. A análise
  da foto é feita sem o texto e o histórico; as propostas são combinadas antes da validação.
  Horários e observações vêm da interpretação textual. O resultado é validado e finalizado pela
  RPC `finish_message_interpretation_job`, na mesma transação que as alterações operacionais.

Cada nova proposta de entrada válida cria um atendimento, inclusive se já existir outro com a mesma
identificação. Sem identificação ou apenas com final de chassi parcial de quatro a sete caracteres,
a entrada recebe `needs_review`; horário ausente ou interpretação incerta também marcam revisão.
Uma identificação inválida gera uma revisão de mensagem. Essa flag no veículo e as propostas
pendentes em `message_interpretation_reviews` são mecanismos distintos.

Para uma mensagem de conclusão, a RPC dá prioridade à mensagem citada. Sem correspondência pela
citação, procura atendimentos ainda ativos pela identificação; múltiplos candidatos ou dados
conflitantes vão para revisão. Uma conclusão vinda do WhatsApp cancela envios pendentes e não
cria outro aviso de pronto. Resultados e decisões geram eventos; falhas de interpretação têm
retentativas e podem aparecer para nova tentativa na interface.

## Fluxo: marcar como pronto na aplicação

1. O operador solicita a conclusão; `mark_vehicle_ready` grava estado, data de conclusão e evento
   e enfileira o aviso na mesma transação. O outbox usa `ready_reply:<vehicle_id>` como chave
   idempotente.
2. Se houver uma foto vinculada a uma mensagem citável, a resposta é `Pronto` com citação. Caso
   contrário, o aviso usa `Pronto: <identificação>`; sem foto citável nem identificação, a RPC
   recusa a conclusão.
3. O worker registra as tentativas e os resultados no outbox e em `vehicle_events`. A falha de
   envio não desfaz o estado; uma falha pode ser reenfileirada pela aplicação.

## Decisões técnicas

- **npm workspaces:** um lockfile, builds por workspace e `npm run build:shared` antes dos demais.
- **RPCs e RLS:** controle de escrita e atomicidade em operações críticas; a chave secreta do
  Supabase pertence somente ao worker.
- **Outbox idempotente:** protege contra novos registros da mesma operação de conclusão.
- **Baileys:** o manifesto declara `@whiskeysockets/baileys ^7.0.0-rc14`; é uma integração não oficial.
- **Datas:** os cálculos de período e a interpretação dos horários usam o fuso de negócio, com
  padrão `America/Sao_Paulo`.
- **Testes:** Vitest por workspace sem rede externa (alguns testes usam loopback); pgTAP em `supabase/tests` usa Supabase local com Docker.
