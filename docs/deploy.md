# Deploy

## Arquitetura ativa

- **Web:** Vercel, projeto `quality10`, root directory `apps/web`.
- **Banco/Auth/Storage:** projeto Supabase Free na região `us-east-1`; migrations versionadas em
  `supabase/migrations`.
- **Worker:** contêiner Docker no PC, gerenciado por `compose.worker.yaml`. A política
  `unless-stopped` reinicia o processo após uma saída e o inicia quando o Docker sobe, desde que
  o contêiner não tenha sido parado manualmente.

## Web — Vercel

O projeto está configurado para usar `apps/web` como root, incluir os workspaces fora desse diretório,
instalar as dependências a partir da raiz e compilar `packages/shared` antes da web.

Variáveis da web (produção, preview e desenvolvimento):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — chave Supabase `sb_publishable_...`.

O `sb_secret` não deve ser configurado na Vercel nem no navegador. O plano Vercel Hobby é restrito
pelos termos da Vercel a uso pessoal/não comercial.

## Supabase

As migrations versionadas em `supabase/migrations` são a fonte do schema. Confira o projeto
vinculado e revise a lista antes de aplicar alterações ao banco de produção:

```bash
npx supabase migration list --linked
npx supabase db push --linked --dry-run
# Após conferir o destino e as migrations pendentes:
npx supabase db push --linked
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
Não rode `supabase config push`: ele pode substituir as configurações de Auth do domínio de produção.

O plano Free pode pausar projetos com pouca atividade e não inclui backups automáticos. Exporte o
banco e as fotos do Storage para um local independente e teste a restauração.

## Worker local — Docker Compose

Execute os comandos na raiz do repositório. O Compose monta a sessão do WhatsApp em um diretório
persistente do host. Em uma instalação nova, crie esse diretório antes de iniciar. Ao migrar uma
sessão, indique o diretório existente. Mantenha o arquivo de ambiente e o estado da sessão privados.
Consulte `apps/whatsapp-worker/.env.example` para os nomes das variáveis e `docs/whatsapp.md`
para as travas de envio.

Neste PC, use o ambiente e a sessão do serviço anterior:

```bash
export QUALITY10_WORKER_ENV_FILE="$HOME/.config/quality10/worker.env"
export QUALITY10_WORKER_AUTH_DIR="$(sed -n 's/^WHATSAPP_AUTH_DIR=//p' "$QUALITY10_WORKER_ENV_FILE")"
export QUALITY10_WORKER_UID="$(id -u)"
export QUALITY10_WORKER_GID="$(id -g)"

docker compose -f compose.worker.yaml build
# Somente na migração do serviço antigo, antes de iniciar o contêiner:
systemctl --user disable --now quality10-worker-local.service
docker compose -f compose.worker.yaml up -d
docker compose -f compose.worker.yaml ps
docker compose -f compose.worker.yaml logs -f worker
```

Para atualizar a imagem e verificar a saúde:

```bash
docker compose -f compose.worker.yaml up -d --build
curl http://127.0.0.1:8789/health
```

O endpoint de saúde fica disponível apenas em loopback no host. Em modo real, confira também
o evento `wa_connected` nos logs. O contêiner usa rede própria, então URLs de Supabase ou OCR
em `127.0.0.1` apontam para ele. Para simular a ingestão pelo host, use o worker de desenvolvimento
descrito no README. O Docker acompanha as configurações de suspensão do PC.

Para voltar ao serviço anterior neste PC, execute `docker compose -f compose.worker.yaml stop worker`
antes de `systemctl --user enable --now quality10-worker-local.service`. A sessão permanece no
diretório do host. Os arquivos systemd versionados em `apps/whatsapp-worker/deploy/` são exemplos
antigos para uma VM OCI.

## Validação

```bash
npm run build:shared
npm run lint
npm run typecheck
npm test
npm run build
npx supabase db reset
npx supabase test db
```

O workflow `.github/workflows/ci.yml` executa as verificações do monorepo e os testes de banco em um
Supabase local efêmero.
