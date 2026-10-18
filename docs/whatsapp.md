# WhatsApp — integração, limitações e operação

## Visão honesta

A integração usa **Baileys** (`@whiskeysockets/baileys` 6.x), biblioteca **não oficial** baseada em
engenharia reversa do WhatsApp Web. Consequências:

- Pode **deixar de funcionar** após atualizações do WhatsApp sem aviso.
- O WhatsApp pode **restringir/banir a conta** que automatizar envios. Use um número dedicado,
  não o número pessoal do proprietário.
- **Não foi validada contra o WhatsApp real neste repositório** — o que existe e está testado é o
  **modo simulação** (pipeline completo, sem conexão). A ativação real é uma etapa explícita,
  descrita abaixo, e deve ser feita em ambiente controlado.

Nada aqui contorna controles de segurança da plataforma.

## Modos de operação

| Modo                 | `WHATSAPP_MODE` | `WHATSAPP_ALLOW_REAL_SEND` | Comportamento                                                                                          |
| -------------------- | --------------- | -------------------------- | ------------------------------------------------------------------------------------------------------ |
| Simulação (padrão)   | `simulation`    | `false`                    | Sem conexão. Envios são registrados como `simulated:true` no outbox/eventos. Nada sai para o WhatsApp. |
| Real somente leitura | `real`          | `false`                    | Conecta e lê o grupo; **não envia** (outbox fica em `failed` com erro explícito `send_disabled`).      |
| Real completo        | `real`          | `true`                     | Lê e envia `Pronto` citando a mensagem original.                                                       |

A trava é dupla: envio real só ocorre com **as duas** variáveis ativas.

## Ativando o modo real (etapa manual e documentada)

1. Use um **número dedicado** e o celular disponível para escanear o QR.
2. No servidor do worker, defina `WHATSAPP_MODE=real` e mantenha `WHATSAPP_ALLOW_REAL_SEND=false`.
3. Reinicie o worker e escaneie o QR impresso no terminal (o estado da sessão fica em
   `WHATSAPP_AUTH_DIR`; use volume persistente no Railway).
4. Confirme no dashboard que o status ficou `connected` e que as mensagens do grupo configurado
   (`WHATSAPP_GROUP_JID` ou `business_settings.whatsapp_group_jid`) estão sendo registradas.
5. Somente após validar a leitura, defina `WHATSAPP_ALLOW_REAL_SEND=true` e faça um teste de
   envio com um veículo de teste (via simulador ou mensagem real de teste).

Para descobrir o JID do grupo: ao conectar, o worker imprime no terminal a lista de grupos da conta
(JID + nome). Também é possível observar `whatsapp_messages.chat_jid` de mensagens recebidas (grupos
terminam em `@g.us`). Copie o valor para `business_settings.whatsapp_group_jid` (tela
Configurações) ou para `WHATSAPP_GROUP_JID`.

## Persistência da sessão

- Estado multi-device salvo em `WHATSAPP_AUTH_DIR` (padrão `.wa-auth`).
- **Sem volume persistente**, cada restart gera novo QR.
- Backup: copie o conteúdo do diretório em local seguro (contém credenciais da sessão — trate
  como segredo; não commite).

## Diagnóstico de desconexões

| Sintoma                            | Causa provável                                  | Ação                                                      |
| ---------------------------------- | ----------------------------------------------- | --------------------------------------------------------- |
| `status=disconnected` após restart | sessão não persistida                           | configurar volume em `WHATSAPP_AUTH_DIR`                  |
| Loop de reconexão                  | rede instável / WhatsApp reiniciando            | worker aplica backoff exponencial (cap 60s); observe logs |
| `status=error` + `logged_out`      | sessão revogada (logout em outro aparelho, ban) | limpar `WHATSAPP_AUTH_DIR`, novo QR, revisar riscos       |
| Mensagens do grupo não chegam      | JID errado ou conta fora do grupo               | conferir `whatsapp_messages.chat_jid` e membership        |
| Envio falha com `send_disabled`    | `WHATSAPP_ALLOW_REAL_SEND=false`                | esperado; ativar só após validação                        |

## Simulador (desenvolvimento e demonstração)

Com `SIMULATOR_ENABLED=true` (padrão em simulação), o worker expõe em `SIMULATOR_PORT` (8788):

- `GET /health` → `{ status, mode, connection }`
- `POST /simulate/incoming` — injeta uma mensagem pelo pipeline real de ingestão:

```bash
curl -s localhost:8788/simulate/incoming -H 'content-type: application/json' -d '{
  "senderName": "João",
  "kind": "image",
  "deliveryTime": "16:30",
  "plate": "ABC1D23",
  "imageBase64": "<jpeg em base64>"
}'
```

A mensagem vira `whatsapp_messages` + `vehicles` + jobs de OCR exatamente como uma mensagem real.
Não é dado fictício de métrica: é o caminho de ingestão operando sem transporte.

## Envio do `Pronto`

- Texto: `Pronto` (fixo, igual ao que o funcionário envia no grupo real).
- A citação da mensagem original usa o `message_id` registrado na ingestão; se a citação não for
  possível, o envio segue sem citação e o fato fica registrado no evento.
- Se a citação falhar em modo real, o worker tenta uma vez sem citação e registra `quoted:false`.
- O resultado real de cada tentativa fica em `whatsapp_outbox` (status/attempts/last_error) e em
  `vehicle_events` (`send_result`).

## Tentativas de envio

- Cada envio tem `attempts`/`max_attempts` (padrão 5). Falhas **transientes** (rede/socket) voltam
  para `pending` automaticamente até esgotar as tentativas; falhas definitivas ficam em `failed` e
  exigem "Tentar novamente" na tela (o RPC `retry_outbox` zera as tentativas).
- Em `WHATSAPP_MODE=real` com `WHATSAPP_ALLOW_REAL_SEND=false`, o outbox é processado e **falha
  com `send_disabled`** — o veículo fica `failed` na UI, sem envio real.
- Envio pós-reconexão: o worker resolve o socket a cada envio (reconexão não invalida a fila).

## Simulador

- Nunca inicia em `WHATSAPP_MODE=real` (recusado no boot).
- Opcionalmente exija header `x-simulator-token` via `SIMULATOR_TOKEN` (recomendado fora do dev
  local). Binds apenas em `127.0.0.1`.
- Em produção: `SIMULATOR_ENABLED=false`.

O worker oferece `GET /health` em um servidor independente do simulador. Em Railway, configure
`HEALTH_HOST=0.0.0.0`, `HEALTH_PORT` e o healthcheck do serviço; mantenha a porta disponível apenas
para o healthcheck da plataforma/rede privada. É um liveness check do processo, não uma verificação
de conectividade com o Supabase.
