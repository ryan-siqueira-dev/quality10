# Arquitetura

## Módulos

1. **Aplicação web** (`apps/web`) — Next.js 16 App Router, TypeScript estrito, Tailwind 4.
   Autentica com Supabase Auth (cookies via `@supabase/ssr`), consulta dados com a sessão do
   usuário (RLS) e chama RPCs para operações críticas. Exportações CSV/PDF são geradas no servidor
   com os mesmos cálculos da tela.

2. **Backend/regras de negócio** — dividido em duas camadas:
   - **Postgres (RPCs `SECURITY DEFINER`)**: transições e escritas controladas (`mark_vehicle_ready`,
     `transition_vehicle`, `update_vehicle_plate`, `update_vehicle_details`, `retry_outbox`, `delete_vehicle`)
     são atômicas e idempotentes no banco. A conclusão grava estado + enfileira o aviso em uma
     única transação.
   - **`packages/shared`**: domínio puro testável (placas, extração de horários, associação de
     mensagens, relatórios, datas) usado por web, worker e OCR.

3. **Banco de dados** (`supabase/migrations`) — Postgres com RLS, índices e constraints. Fotos
   ficam em Supabase Storage (buckets privados), nunca em colunas.

4. **Worker de mensagens** (`apps/whatsapp-worker`) — processo persistente (não serverless):
   - Loops de **outbox** (envio do `Pronto`) e **jobs** (`claim_next_job` RPC).
   - **Ingestão** única para simulador e WhatsApp real (`ingest.ts`).
   - **OCR** de imagens.
   - Modo simulação por padrão; Baileys carregado dinamicamente apenas no modo real.

5. **Processamento de imagens/OCR** — motor em `packages/shared/src/ocr` (sharp + tesseract.js),
   exposto opcionalmente como HTTP em `apps/ocr-service` (contrato `POST /ocr/plate`). O contrato é
   estável: o motor pode ser substituído sem tocar no restante. O worker oferece `GET /health`
   independente do simulador.

6. **Relatórios** — funções puras em `packages/shared/src/reports.ts`; a web materializa com dados
   reais do banco e exporta.

## Fluxo: marcar como pronto

1. Usuário clica em "Marcar como pronto" → RPC `mark_vehicle_ready`.
2. A RPC valida o estado, grava `ready` + `completed_at`, cria o evento e insere o registro em
   `whatsapp_outbox` com `idempotency_key = ready_reply:<vehicle_id>` (cliques repetidos não
   duplicam envio).
3. O worker envia `Pronto` citando a mensagem original (quando há `message_id`); registra o
   resultado real em `vehicle_events` e `whatsapp_outbox`.
4. Falha do WhatsApp nunca desfaz a conclusão; o usuário pode pedir nova tentativa (`retry_outbox`).

## Fluxo: ingestão de mensagens

`IncomingMessage` (simulador ou Baileys) → `whatsapp_messages` (chave única, idempotente) →
`associateMessages` (citação > mesma mensagem > janela temporal do remetente > placa) →
`vehicles` + `vehicle_messages` + `vehicle_events` → jobs de OCR para fotos sem placa.

Ambiguidade ou ausência de horário ⇒ `needs_review = true` (fila de revisão na web).

## Decisões técnicas

- **Monorepo npm workspaces** — um lockfile, builds independentes, sem ferramenta extra.
- **`@quality10/shared` com entrypoints separados**: `.` é seguro para o navegador (puro);
  `./node` traz OCR (sharp/tesseract.js) e hashing de chaves (node:crypto). Evita que o bundle
  web tente empacotar módulos nativos.
- **RPCs em Postgres para transições críticas** — atomicidade real entre estado do veículo e fila
  de saída; RLS protege o restante.
- **Outbox com `idempotency_key` única** — proteção contra cliques duplicados, reenvios e
  reprocessamentos.
- **Simulador HTTP no worker** — caminho real de ingestão para testes/demonstração sem WhatsApp
  (não é dado fictício: passa pelo mesmo pipeline).
- **Baileys 6.x estável** (não o RC 7) carregado por import dinâmico — testes nunca tocam rede.
- **`America/Sao_Paulo`** aplicado via `date-fns-tz` em todo cálculo de período.
