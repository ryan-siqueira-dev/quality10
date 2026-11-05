# Deploy

## Arquitetura ativa

- **Web:** Vercel, projeto `quality10`, root directory `apps/web`.
- **Banco/Auth/Storage:** projeto Supabase Free na região `us-east-1`; migrations versionadas em
  `supabase/migrations`.
- **Worker ativo:** processo Node.js no PC, gerenciado pelo serviço de usuário systemd
  `quality10-worker-local.service`. Ele permanece ativo enquanto o computador está ligado; não há
  janela de 07:00–19:00 na configuração local atual.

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

## Worker local — systemd de usuário

Nesta máquina, `quality10-worker-local.service` usa o checkout em
`/home/ryans/Projects/quality10`, carrega as variáveis de
`~/.config/quality10/worker.env` e inicia `apps/whatsapp-worker/dist/index.js` por meio de
`~/.local/share/quality10/worker-schedule.sh`. O script usa `systemd-inhibit` para impedir a
suspensão enquanto o processo está ativo e reinicia o processo em caso de saída. Esses arquivos
locais não são os arquivos de implantação versionados no repositório.

A configuração observada usa WhatsApp real, envio real habilitado, simulador desativado,
`OCR_MODE=gemini` e interpretação de mensagens habilitada. A sessão persistente fica no caminho
configurado por `WHATSAPP_AUTH_DIR`; a porta de saúde está em `127.0.0.1:8789`. Não publique o
arquivo de ambiente, credenciais ou estado da sessão. Consulte os arquivos `*.env.example` para
nomes de variáveis e `docs/whatsapp.md` para as travas de envio.

Para inspecionar e atualizar o processo local:

```bash
systemctl --user status quality10-worker-local.service
journalctl --user -u quality10-worker-local.service -f
curl http://127.0.0.1:8789/health
npm run build:shared
npm run build --workspace=apps/whatsapp-worker
systemctl --user restart quality10-worker-local.service
```

Reiniciar causa uma breve desconexão e reconexão do WhatsApp. Como o serviço executa a saída
compilada do checkout e usa o banco configurado em seu ambiente, alterações nessa cópia e
migrations no projeto vinculado podem afetar a operação real. Verifique a branch, o destino do
banco e a compatibilidade antes de aplicar; confirme a reconexão e os logs após reiniciar.

Os arquivos em `apps/whatsapp-worker/deploy/` descrevem uma configuração antiga para uma VM OCI
com serviço de sistema e horários comerciais; não representam o serviço local ativo.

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
