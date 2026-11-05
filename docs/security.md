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
- As tabelas operacionais expostas têm RLS e privilégios específicos; usuários autenticados podem
  ler dados operacionais conforme as políticas. Exclusão de veículos e configurações exigem admin.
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
- O logger do worker oculta valores em campos com nomes associados a segredos e trunca strings.
  Isso não garante remoção de informação sensível de texto livre; proteja os logs.
- Sessão do WhatsApp (`WHATSAPP_AUTH_DIR`) contém credenciais — trate como segredo e mantenha-o em diretório
  persistente e com acesso restrito no computador que executa o worker.
- Storage privado: fotos e arquivos exigem sessão (URLs assinadas temporárias). Exceção: a política
  anônima permite acesso às fotos de veículos recebidos no dia atual em
  `America/Sao_Paulo`; a página pública gera URLs assinadas de uma hora. A política de fotos não
  herda o limite de 100 resultados do RPC público.

## Entradas e mídia

- Zod valida entradas em vários fluxos da web, do simulador e do serviço OCR; as RPCs também
  aplicam suas próprias validações.
- Limites independentes: o serviço OCR usa 10 MiB por padrão (configurável até 30 MiB); o simulador
  aceita imagens de até 10 MiB e o formulário de foto manual até 15 MiB. O bucket está configurado
  para 15 MiB e MIME JPEG, PNG ou WebP.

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
  restrita por RLS (`is_public_vehicle_photo`) às fotos dos veículos recebidos no dia atual. O
  worker grava fotos como `service_role`; usuários autenticados também podem enviar fotos manuais
  à própria pasta temporária `manual/<auth.uid()>/` e apagar arquivos dessa pasta ainda não usados.
- A configuração da web adiciona headers como `X-Frame-Options`, `nosniff`, `Referrer-Policy` e
  diretivas CSP de enquadramento, base e formulário. Existe um helper `isSameOrigin`, mas o código
  atual não o invoca nas rotas; não se deve presumir validação global de `Origin`/`Sec-Fetch-Site`.

## Após o primeiro administrador (produção)

1. Mantenha o signup público desabilitado no Supabase Auth. Crie contas e atribua papéis pelo
   Dashboard; com signup aberto, qualquer pessoa da internet pode criar uma conta `operator`.
2. Revise os papéis periodicamente (tabela `profiles`).
