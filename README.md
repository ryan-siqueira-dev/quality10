# Quality 10 — Gestão da Lavação

Sistema profissional de gestão operacional para lavação de veículos. Os funcionários continuam
enviando fotos e horários no grupo do WhatsApp; o sistema organiza a fila, interpreta dados dos
veículos, acompanha o andamento e responde `Pronto` quando o veículo é concluído. Inclui
relatórios de produtividade com exportação em PDF/CSV.

## Funcionalidades

- **Dashboard operacional**: contadores do dia, fila por horário de entrega, busca por placa,
  filtros, atrasos em destaque, estado do serviço de mensagens.
- **Ciclo de vida**: Aguardando → Lavando → Pronto (+ Erro de processamento), com eventos e
  correções auditáveis.
- **Fila de saída (outbox)**: a conclusão nunca se perde por falha no WhatsApp; o envio é
  idempotente, com tentativas e reenvio manual.
- **Interpretação de mensagens**: quando ativada, a IA lê texto antes da foto e extrai
  identificações, horários e observações; dados incertos ficam sinalizados para revisão.
- **OCR de placas e chassi**: o modo `gemini` usa Gemini com Tesseract como reserva;
  `internal` usa Tesseract e `service` chama o serviço OCR. Leituras incertas exigem revisão.
- **Relatórios**: diário, semanal, mensal e semestral com pontualidade, médias, comparações e
  gráficos — todos calculados sobre dados reais do banco.

## Estrutura

```
apps/web                Next.js 16 (dashboard, relatórios, configurações)
apps/whatsapp-worker    Worker Node (ingestão, interpretação, outbox, OCR, simulador, Baileys)
apps/ocr-service        Serviço HTTP de OCR (motor substituível)
packages/shared         Domínio compartilhado (placas, associação, relatórios, datas, OCR)
supabase/migrations     Schema + RLS + RPCs versionadas
docs/                   Documentação (deploy, WhatsApp, OCR, relatórios, segurança)
```

## Pré-requisitos

- Node.js ≥ 22
- npm 11.19.0 (fixado em `package.json`)
- Docker (para o Supabase local) **ou** um projeto Supabase hospedado
- Tesseract 5.x (opcional; o OCR padrão usa tesseract.js/WASM e não exige binário do sistema)

## Início rápido

```bash
# 1. Dependências
npm install
npm run build:shared

# 2. Banco local (exige Docker com acesso ao socket; usa supabase/migrations)
npx supabase start
npx supabase db reset   # recria o banco local e apaga seus dados

# 3. Gera apps/web/.env.local, apps/whatsapp-worker/.env e apps/ocr-service/.env
npm run setup:local

# 4. Suba os processos (um terminal cada)
npm run dev:worker     # fila de saída + ingestão + simulador (porta 8788)
npm run dev:web        # http://localhost:3000
npm run dev:ocr        # opcional — o worker usa OCR interno por padrão
```

1. O cadastro público está desabilitado e a tela de login não cria contas. No Supabase Studio
   local (`http://127.0.0.1:54323`), crie um usuário em **Authentication → Users** e confirme
   seu e-mail. Para torná-lo administrador, execute no SQL Editor **do projeto local**:

```sql
update public.profiles set role = 'admin' where email = 'voce@empresa.com';
```

2. Faça login na aplicação com a conta criada. Para testar o fluxo sem WhatsApp, injete uma
   mensagem pelo simulador. Com a configuração gerada por `setup:local`, a interpretação de
   mensagens por IA está desligada e o OCR usa o motor interno:

```bash
curl -s localhost:8788/simulate/incoming -H 'content-type: application/json' -d "{
  \"senderName\": \"João\", \"kind\": \"image\", \"deliveryTime\": \"16:30\",
  \"plate\": \"ABC1D23\",
  \"imageBase64\": \"$(base64 -w0 foto.jpg)\"
}"
```

Opcionalmente, envie o horário em mensagem separada (no fluxo sem IA, a associação usa a janela
temporal):

```bash
curl -s localhost:8788/simulate/incoming -H 'content-type: application/json' -d '{
  "senderName": "João", "kind": "text", "body": "o carro do zé entrega 16h30"
}'
```

3. No dashboard, acompanhe o veículo e marque-o como pronto. Em simulação, o worker registra
   o envio com `simulated:true` no outbox/eventos, sem enviar mensagens ao WhatsApp. Conforme
   a referência disponível, o aviso cita a mensagem original ou inclui uma identificação.

## Comandos

| Comando                                      | Descrição                                            |
| -------------------------------------------- | ---------------------------------------------------- |
| `npm run build`                              | Build de todos os workspaces                         |
| `npm run typecheck`                          | Verificação de tipos (TS estrito)                    |
| `npm run lint`                               | ESLint                                               |
| `npm run test`                               | Testes (Vitest) — nenhum teste envia mensagens reais |
| `npm run dev:web` / `dev:worker` / `dev:ocr` | Desenvolvimento por app                              |

## Variáveis de ambiente

Consulte `.env.example` na raiz e os `.env.example` de cada app. Resumo:

- **Web**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- **Worker**: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `WHATSAPP_MODE`, `WHATSAPP_ALLOW_REAL_SEND`,
  `WHATSAPP_GROUP_NAME`, `WHATSAPP_GROUP_JID`, `WHATSAPP_AUTH_DIR`, `OCR_MODE`,
  `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_INTERPRETATION_MODEL`,
  `MESSAGE_INTERPRETATION_ENABLED`, `OCR_SERVICE_URL`, `SIMULATOR_ENABLED`, `SIMULATOR_PORT`,
  `HEALTH_HOST`, `HEALTH_PORT`, `POLL_INTERVAL_MS`
- **OCR**: `OCR_PORT`, `OCR_HOST`, `OCR_ENGINE`, `OCR_MAX_BYTES`

Nunca commite valores reais. `.env` está no `.gitignore`.

## Documentação

- [docs/architecture.md](docs/architecture.md) — módulos, contratos e decisões
- [docs/deploy.md](docs/deploy.md) — Vercel, Supabase e operação do worker
- [docs/whatsapp.md](docs/whatsapp.md) — modo simulação, ativação real, limites do Baileys
- [docs/public-viewer.md](docs/public-viewer.md) — visualização pública
- [docs/ocr.md](docs/ocr.md) — pipeline de placas e como trocar o motor
- [docs/reports.md](docs/reports.md) — fórmulas dos indicadores
- [docs/security.md](docs/security.md) — papéis, RLS e primeiro administrador

## CI

O GitHub Actions executa lint, typecheck, testes, builds e testes pgTAP das migrations/RLS em um
Supabase local efêmero.

## Limitações conhecidas

- A integração real com WhatsApp usa Baileys (biblioteca não oficial): há risco de restrição da
  conta e de quebra por atualizações do WhatsApp. O modo padrão é **simulação**; a ativação real
  é explícita e documentada.
- O OCR pode errar placas em fotos difíceis; confiança baixa sempre exige confirmação manual.
