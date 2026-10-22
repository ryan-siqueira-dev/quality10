# Segurança e autenticação

## Papéis

| Papel      | Pode                                                                                |
| ---------- | ----------------------------------------------------------------------------------- |
| `admin`    | tudo: configurações, funcionários, relatórios                                       |
| `operator` | acompanhar a fila, alterar estados, corrigir placas, marcar como pronto, relatórios |

Papel fica em `profiles.role`. Rotas admin são bloqueadas no `proxy.ts` **e** verificadas no
servidor.

## Supabase Auth e RLS

- Login por e-mail/senha (Supabase Auth). O formulário não oferece cadastro; novas contas são criadas
  manualmente pelo proprietário em **Authentication → Users**. Mantenha o provedor Email ativo para
  login/recuperação e a opção de signup público desativada no projeto hospedado.
- Não há usuários ou senhas no código.
- Toda tabela tem RLS: leituras para `authenticated`; escritas conforme política; exclusão e
  configurações restritas a admin.
- Operações críticas passam por RPCs `SECURITY DEFINER` (`mark_vehicle_ready`, `transition_vehicle`,
  `update_vehicle_plate`, `update_vehicle_details`, `retry_outbox`, `delete_vehicle` — a última
  exige `is_admin()`).
- A chave secreta Supabase `sb_secret` só é usada pelo worker; nunca no navegador.

## Primeiro administrador

Em produção, o signup público fica desabilitado. Crie o primeiro usuário em **Supabase Dashboard →
Authentication → Users**, marque o e-mail como confirmado e então promova-o no SQL Editor:

```sql
update public.profiles
set role = 'admin'
where email = 'voce@empresa.com';
```

O trigger cria o perfil inicial como `operator`; a promoção SQL é a exceção para bootstrap. Crie os
demais usuários pelo Dashboard e atribua papéis adequados.

## Credenciais e segredos

- `.env` no `.gitignore`; use `.env.example` como modelo (sem valores reais).
- Logs do worker **redigem** chaves e truncam conteúdo de mensagens.
- Sessão do WhatsApp (`WHATSAPP_AUTH_DIR`) contém credenciais — trate como segredo e use volume
  restrito no servidor.
- Storage privado: fotos e arquivos exigem sessão (URLs assinadas temporárias). Exceção: os veículos
  exibidos em `/visualizacao` têm suas fotos liberadas a visitantes por URLs assinadas, com escopo
  limitado pela política `vehicle photos public read`.

## Entradas e mídia

- Validação com Zod em todas as entradas (web, simulador, OCR).
- Limites: 10 MB por imagem (OCR) e MIME restrito no bucket de fotos.

## Endurecimento já aplicado no código

- RPCs exigem sessão (`auth.uid()` não nulo) e tiveram `EXECUTE` revogado de `public`/`anon`;
  `claim_next_job`/`claim_next_outbox` são exclusivos do `service_role`.
- Mudança de `profiles.role` por usuário autenticado não-admin é bloqueada por trigger (a promoção
  do primeiro admin continua sendo feita via SQL, como acima). A checagem usa `auth.uid()` porque
  `current_user` dentro do trigger `SECURITY DEFINER` é o dono da função.
- Usuários autenticados têm leitura conforme RLS, mas não podem gravar diretamente nas tabelas
  operacionais de veículos, mensagens, eventos, jobs, conexão e outbox. A ingestão é feita pelo
  worker com a chave secreta; mudanças da web passam por RPCs ou políticas restritas de admin.
- `supabase test db` verifica as permissões de gravação, a proteção contra autopromoção a admin e a
  RPC de edição limitada dos detalhes do veículo.
- Bucket de Storage privado: leitura autenticada e, para a visualização pública, leitura anônima
  restrita por RLS (`is_public_vehicle_photo`) às fotos dos veículos atualmente exibidos; escrita de
  fotos é feita pelo worker (`service_role`).
- Rotas POST da web validam `Origin`/`Sec-Fetch-Site`; headers de segurança (X-Frame-Options,
  nosniff, Referrer-Policy, frame-ancestors) configurados.

## Após o primeiro administrador (produção)

1. Mantenha o signup público desabilitado no Supabase Auth. Crie contas e atribua papéis pelo
   Dashboard; com signup aberto, qualquer pessoa da internet pode criar uma conta `operator`.
2. Revise os papéis periodicamente (tabela `profiles`).
