# Deploy

## Arquitetura ativa

- **Web:** Vercel, projeto `quality10`, root directory `apps/web`.
- **Banco/Auth/Storage:** projeto Supabase Free na região `us-east-1`; migrations versionadas em
  `supabase/migrations`.
- **Worker:** VM OCI Always Free `VM.Standard.E2.1.Micro` em `sa-saopaulo-1`; Node.js e OCR interno.
  O serviço systemd inicia o worker às 07:00 e o encerra às 19:00, de segunda a sexta, no fuso
  `America/Sao_Paulo`.

## Web — Vercel

O projeto está configurado para usar `apps/web` como root, incluir os workspaces fora desse diretório,
instalar as dependências a partir da raiz e compilar `packages/shared` antes da web.

Variáveis da web (produção, preview e desenvolvimento):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — chave Supabase `sb_publishable_...`.

O `sb_secret` não deve ser configurado na Vercel nem no navegador. O plano Vercel Hobby é restrito
pelos termos da Vercel a uso pessoal/não comercial.

## Supabase

No projeto novo, as sete migrations foram aplicadas. Para consultar o estado ou aplicar migrations
futuras:

```bash
npx supabase migration list --project-ref <project-ref>
npx supabase db push --project-ref <project-ref>
```

Os testes pgTAP de segurança estão em `supabase/tests/security.test.sql` e cobrem as permissões de
gravação, a proteção contra autopromoção e a RPC de edição limitada.

Antes do primeiro acesso:

1. Defina o `Site URL` do Auth como a URL de produção e adicione a mesma origem à lista de redirects.
2. Mantenha o provedor **Email** habilitado para login e recuperação de senha, mas deixe novos
   cadastros desabilitados. Crie o primeiro usuário em **Authentication → Users** no Dashboard e
   marque o e-mail como confirmado.
3. Promova esse usuário para `admin` no SQL Editor, como descrito em `docs/security.md`.
4. Crie todos os usuários adicionais pelo Dashboard; não habilite signup público para a operação.

O `supabase/config.toml` mantém valores locais de desenvolvimento (localhost e cadastro desabilitado).
Não rode `supabase config push` para produção sem revisar o diff; isso pode substituir as configurações
de Auth do domínio de produção.

O plano Free pode pausar projetos com pouca atividade e não inclui backups automáticos. Exporte o
banco e as fotos do Storage para um local independente e teste a restauração.

## Worker — OCI Always Free

VM criada: `VM.Standard.E2.1.Micro`, Oracle Linux 9, com volume de boot de 50 GB e swap local. A VM está na rede
privada `10.10.0.0/16`, com saída para a internet; a única entrada liberada é SSH a partir do IP de
administração. O healthcheck fica em `127.0.0.1:8789`, e o simulador está desativado.

O ambiente fica em `/etc/quality10/worker.env`, com permissão restrita, e a sessão WhatsApp persistente
fica em `/var/lib/quality10/wa-auth`. Não copie `.env`, `.wa-auth` ou credenciais para o repositório.

Valores iniciais do worker:

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY` — chave de servidor Supabase `sb_secret_...`.
- `WHATSAPP_MODE=real`
- `WHATSAPP_ALLOW_REAL_SEND=true`
- `SIMULATOR_ENABLED=false`
- `OCR_MODE=gemini`
- `GEMINI_API_KEY` — chave da API Gemini (secreta, mesmo cuidado do `SUPABASE_SECRET_KEY`)
- `WHATSAPP_GROUP_NAME=OMODA LAVACAO` — o worker localiza o JID do grupo sozinho ao conectar
- `WHATSAPP_AUTH_DIR=/var/lib/quality10/wa-auth`
- `POLL_INTERVAL_MS=5000`

Unidades systemd e janela de operação versionadas em `apps/whatsapp-worker/deploy/`. O worker aguarda
o horário de abertura no fuso `America/Sao_Paulo`; um timer inicia o serviço às 07:00 e outro o encerra
às 19:00, de segunda a sexta. Para inspecionar durante o expediente:

```bash
sudo systemctl status quality10-worker
sudo journalctl -u quality10-worker -f
curl http://127.0.0.1:8789/health
```

**Limites:** a VM E2 Micro tem 1 GB de RAM e CPU compartilhada; OCR pode ser lento e precisa ser
monitorado com fotos reais. A cota OCI é Always Free, mas a Oracle pode recolher instâncias com CPU
e rede muito baixas por sete dias. Se isso acontecer ou o limite de recursos for insuficiente, o
worker ficará indisponível.

O worker está inicialmente em simulação. Para receber mensagens reais, será necessário habilitar o
modo real, manter o volume de autenticação e parear o número pelo WhatsApp. Mensagens enviadas fora
do horário não são processadas enquanto o worker está parado.

## Validação

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx supabase db reset
npx supabase test db
```

O workflow `.github/workflows/ci.yml` executa as verificações do monorepo e os testes de banco em um
Supabase local efêmero.
