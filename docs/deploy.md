# Deploy

O projeto é implantado em três alvos independentes. Nenhum deles foi implantado por este
repositório — os passos abaixo devem ser executados na plataforma escolhida.

## 1. Banco — Supabase

1. Crie um projeto em [supabase.com](https://supabase.com) (plano free é suficiente para começar).
2. Anote `Project URL`, `anon key` e `service_role key` (Settings → API).
3. Aplique as migrations (qualquer um):
   - `npx supabase link --project-ref <ref>` e `npx supabase db push`; ou
   - SQL Editor: cole e execute, em ordem, os arquivos de `supabase/migrations/`.
4. Crie o primeiro administrador (ver `docs/security.md`).
5. O bucket de Storage (`vehicle-photos`) é criado pela migration
   `20261016180200_storage_buckets.sql`.
6. Configure backup: Supabase → Database → Backups (ou `pg_dump` periódico documentado abaixo).

## 2. Web — Vercel

1. Importe o repositório na Vercel e aponte para `apps/web` (Root Directory).
2. Build: `npm run build` (com install na raiz: `npm install` — workspaces).
   Configure na Vercel:
   - Install Command: `npm install`
   - Build Command: `npm run build -w apps/web`
   - Output Directory: `.next` (padrão)
3. Variáveis de ambiente:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Deploy. O app usa `proxy.ts` para sessão — funciona em runtime Node da Vercel.

## 3. Worker — Railway

O worker é um processo persistente (não use Vercel/edge/serverless).

1. Novo projeto/serviço no Railway a partir do repositório (Root Directory: `apps/whatsapp-worker`).
2. Build/Start:
   - Build: `npm install && npm run build -w @quality10/shared && npm run build`
   - Start: `node dist/index.js`
   (ou um Dockerfile com `node:22-bookworm-slim`, `npm ci`, builds acima e `CMD ["node","dist/index.js"]`)
3. Variáveis (ver `.env.example` do worker):
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - `WHATSAPP_MODE=simulation` (inicialmente)
   - `WHATSAPP_ALLOW_REAL_SEND=false`
   - `WHATSAPP_GROUP_JID`, `WHATSAPP_AUTH_DIR=/data/wa-auth`
   - `OCR_MODE=internal` (ou `service` + `OCR_SERVICE_URL`)
4. **Volume persistente**: monte um volume em `/data` para `WHATSAPP_AUTH_DIR` — sem ele, a sessão
   autenticada do WhatsApp se perde a cada deploy/restart (exigindo novo QR).
5. Serviço OCR (opcional): segundo serviço com Root Directory `apps/ocr-service`,
   `npm run build` + `node dist/server.js`, porta `OCR_PORT=8787` (exposta internamente; use
   `OCR_MODE=service` no worker apontando para o hostname do serviço).

## Comandos úteis

```bash
# migrations em banco remoto
npx supabase link --project-ref <ref>
npx supabase db push

# backup manual do banco
pg_dump "$SUPABASE_DB_URL" --format=custom --file=backup-$(date +%F).dump

# restauração
pg_restore "$SUPABASE_DB_URL" --clean --if-exists backup-2026-10-16.dump
```

## Checklist pós-deploy

- [ ] Login funciona e rotas exigem autenticação
- [ ] Dashboard mostra estado "Simulação" do serviço de mensagens
- [ ] "Marcar como pronto" cria linha em `whatsapp_outbox` e o worker a processa
- [ ] Export CSV/PDF baixa com dados reais
- [ ] Logs do worker não contêm chaves/senhas
- [ ] Cadastro aberto desabilitado após o primeiro admin (Auth → enable_signups=false)

## Custos recorrentes conhecidos

- Vercel: free tier (hobby)
- Supabase: free tier (limite de 500 MB de banco e 1 GB de storage)
- Railway: ~US$ 5/mês por serviço ativo (worker + OCR opcional)
- Domínio: opcional
