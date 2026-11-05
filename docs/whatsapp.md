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
(JID + nome) e grava em `groups.json`. Com `WHATSAPP_GROUP_NAME` (ex.: `OMODA LAVACAO`), o próprio
worker localiza o grupo nessa lista a cada conexão e grava o JID em
`business_settings.whatsapp_group_jid`. A busca ignora acentos, pontuação e caixa, e só aceita uma
correspondência: nome ausente ou repetido gera o log `wa_group_unresolved` e o worker não ingere nem
envia nada até a próxima conexão resolver o grupo. Sem `WHATSAPP_GROUP_NAME`, use o JID direto em
`WHATSAPP_GROUP_JID` ou na tela Configurações.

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

## Interpretação de mensagens com IA

A interpretação completa é opcional e usa `GEMINI_API_KEY` e
`GEMINI_INTERPRETATION_MODEL` (padrão `gemini-3.1-flash-lite`). Após aplicar as migrações,
configure `MESSAGE_INTERPRETATION_ENABLED=true` no ambiente do worker e reinicie o processo.
A ativação exige chave e uma fila de interpretação disponível; em modo real, configure o grupo
por nome ou JID. Sem grupo resolvido, o worker não processa mensagens. Com a opção desligada,
o processamento anterior continua ativo e nenhuma tarefa de IA é criada.

O worker envia à API Gemini a mensagem, a foto quando houver e até 20 mensagens recentes do
mesmo grupo, além da mensagem citada se necessário. A fila só considera mensagens recebidas com
a interpretação ativa; ela não reprocessa o histórico anterior. O processamento usa respostas
estruturadas e valida as referências, identificações e dados antes de alterar veículos.

Identificação inequívoca permite criar ou complementar veículos. Dados conflitantes, referências
incertas e identificações inválidas aparecem em **Mensagens para revisão** na operação, junto
à mensagem original e, quando disponível, à foto. A confirmação é registrada no histórico;
uma conclusão recebida não enfileira resposta e cancela envios pendentes. Pedidos já em envio
podem não ser canceláveis. Falhas são tentadas novamente até cinco vezes; falhas definitivas
aparecem na tela. Áudios não são interpretados.

No simulador, a resposta HTTP confirma o registro da mensagem: o veículo é criado de forma
assíncrona. A IA interpreta os campos enviados na mensagem; o OCR anterior não roda em paralelo.

## Lista de veículos em texto

Com a interpretação por IA desligada, aplicam-se as regras abaixo.

- Uma mensagem de texto com linhas `CHASSI DATA HORÁRIO - MODELO COR` cria um veículo por linha,
  **sem foto**. Ex.: `LVUGTBHD6VD030171 30/10/2026 09:00 - OMODA PRATA`.
- Linhas sem data usam o dia do cabeçalho (`ENTREGA DE SEXTA`, `ENTREGA DE SABADO`), na próxima
  ocorrência a partir da data da mensagem. Sem data nem cabeçalho, vale o horário do dia.
- Observações após outro hífen (ex.: `ESTA NO SHOWROOM`) ficam em `vehicles.notes`.
- Chassi com dígito verificador inválido entra com `needs_review = true`.
- Reenviar a mesma lista atualiza os veículos existentes e não duplica.
- A lista nunca é tratada como horário de entrega de uma foto.
- A foto individual completa o cadastro: pelo chassi da legenda, pelo sufixo do vidro (via OCR) ou
  pela placa.

## Envio do `Pronto`

- Texto: `Pronto` (fixo, igual ao que o funcionário envia no grupo real).
- Só é enviado para veículo com **foto individual**. Veículo que entrou por lista de texto, sem
  foto, muda de status normalmente, mas não gera resposta. Quando a foto chega e vincula ao veículo,
  ele passa a ser elegível e a citação é a própria foto.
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
