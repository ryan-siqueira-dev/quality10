# Segurança e autenticação

## Papéis

| Papel | Pode |
| --- | --- |
| `admin` | tudo: configurações, funcionários, relatórios |
| `operator` | acompanhar a fila, alterar estados, corrigir placas, marcar como pronto, relatórios |

Papel fica em `profiles.role`. Rotas admin são bloqueadas no `proxy.ts` **e** verificadas no
servidor.

## Supabase Auth e RLS

- Login por e-mail/senha (Supabase Auth). Não há usuários ou senhas no código.
- Toda tabela tem RLS: leituras para `authenticated`; escritas conforme política; exclusão e
  configurações restritas a admin.
- Operações críticas passam por RPCs `SECURITY DEFINER` (`mark_vehicle_ready`, `transition_vehicle`,
  `update_vehicle_plate`, `retry_outbox`, `delete_vehicle` — a última exige `is_admin()`).
- A `service_role key` só é usada pelo worker; nunca no navegador.

## Primeiro administrador

1. Inicie a aplicação e acesse `/login`.
2. Crie a conta do primeiro usuário (sign up com e-mail/senha) — o trigger cria o `profiles` como
   `operator`.
3. No Supabase (SQL Editor ou `psql`), promova o usuário:

```sql
update public.profiles
set role = 'admin'
where email = 'voce@empresa.com';
```

4. Faça login novamente. O menu de configurações passa a ficar disponível.

## Credenciais e segredos

- `.env` no `.gitignore`; use `.env.example` como modelo (sem valores reais).
- Logs do worker **redigem** chaves e truncam conteúdo de mensagens.
- Sessão do WhatsApp (`WHATSAPP_AUTH_DIR`) contém credenciais — trate como segredo e use volume
  restrito no servidor.
- Storage privado: fotos e arquivos exigem sessão (URLs assinadas temporárias).

## Entradas e mídia

- Validação com Zod em todas as entradas (web, simulador, OCR).
- Limites: 10 MB por imagem (OCR) e MIME restrito no bucket de fotos.

## Endurecimento já aplicado no código

- RPCs exigem sessão (`auth.uid()` não nulo) e tiveram `EXECUTE` revogado de `public`/`anon`;
  `claim_next_job`/`claim_next_outbox` são exclusivos do `service_role`.
- Mudança de `profiles.role` por usuário autenticado não-admin é bloqueada por trigger (a promoção
  do primeiro admin continua sendo feita via SQL, como acima).
- Bucket de Storage privado: leitura autenticada; escrita de fotos é feita pelo worker (`service_role`).
- Rotas POST da web validam `Origin`/`Sec-Fetch-Site`; headers de segurança (X-Frame-Options,
  nosniff, Referrer-Policy, frame-ancestors) configurados.

## Após o primeiro administrador (produção)

1. **Desabilite o cadastro aberto** no Supabase (Auth → Settings → `enable_signups = false`) e crie
   usuários por convite/admin. Com signup aberto, qualquer pessoa da internet vira `operator`.
2. Ative a confirmação de e-mail se mantiver signup.
3. Revise os papéis periodicamente (tabela `profiles`).
