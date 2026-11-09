# WhatsApp — integração, limitações e operação

## Visão honesta

A integração usa **Baileys** (`@whiskeysockets/baileys` `^7.0.0-rc14`), biblioteca **não oficial** baseada em
engenharia reversa do WhatsApp Web. Consequências:

- Pode **deixar de funcionar** após atualizações do WhatsApp sem aviso.
- O WhatsApp pode **restringir/banir a conta** que automatizar envios. Use um número dedicado,
  não o número pessoal do proprietário.
- O projeto possui operação conectada ao WhatsApp real; os testes automatizados usam simulação
  e não fazem chamadas à rede externa nem envios reais; alguns usam HTTP em loopback. Resultado de testes locais não garante entrega real.

Nada aqui contorna controles de segurança da plataforma.

## Modos de operação

| Modo                 | `WHATSAPP_MODE` | `WHATSAPP_ALLOW_REAL_SEND` | Comportamento                                                                                          |
| -------------------- | --------------- | -------------------------- | ------------------------------------------------------------------------------------------------------ |
| Simulação (padrão)   | `simulation`    | `false`                    | Sem conexão. Envios são registrados como `simulated:true` no outbox/eventos. Nada sai para o WhatsApp. |
| Real somente leitura | `real`          | `false`                    | Conecta e lê o grupo; **não envia** (outbox fica em `failed` com erro explícito `send_disabled`).      |
| Real completo        | `real`          | `true`                     | Lê o grupo e envia confirmações pela fila de saída.                                                    |

A trava é dupla: envio real só ocorre com **as duas** variáveis ativas.

## Ativando o modo real (etapa manual e documentada)

1. Use um **número dedicado** e o celular disponível para escanear o QR.
2. No servidor do worker, defina `WHATSAPP_MODE=real` e mantenha `WHATSAPP_ALLOW_REAL_SEND=false`.
3. Reinicie o worker e escaneie o QR impresso no terminal (o estado da sessão fica em
   `WHATSAPP_AUTH_DIR`; mantenha essa pasta persistente).
4. Confirme no dashboard que o status ficou `connected` e que as mensagens do grupo configurado
   (`WHATSAPP_GROUP_JID` ou `business_settings.whatsapp_group_jid`) estão sendo registradas.
5. Somente após validar a leitura, defina `WHATSAPP_ALLOW_REAL_SEND=true` e faça um teste de
   envio com um veículo de teste. O simulador valida o fluxo sem envio real; a entrega real exige
   uma verificação controlada no grupo correto.

Para descobrir o JID do grupo: ao conectar, o worker registra a quantidade de grupos e salva a lista da conta
(JID + nome) em `groups.json` dentro de `WHATSAPP_AUTH_DIR`. Esses registros podem
conter dados privados. Com `WHATSAPP_GROUP_NAME`, o próprio
worker localiza o grupo nessa lista a cada conexão e grava o JID em
`business_settings.whatsapp_group_jid`. A busca ignora acentos, pontuação e caixa, e só aceita uma
correspondência: nome ausente ou repetido gera o log `wa_group_unresolved`. Sem
`WHATSAPP_GROUP_NAME`, use o JID direto em `WHATSAPP_GROUP_JID` ou na tela Configurações.

Para receber também um grupo de teste, configure `WHATSAPP_TEST_GROUP_NAME` ou
`WHATSAPP_TEST_GROUP_JID` no ambiente do worker. Quando ambos são definidos, o nome tem precedência
e precisa ter uma única correspondência; uma falha gera `wa_test_group_unresolved`. Os dois grupos
usam o mesmo Supabase configurado em `SUPABASE_URL`. A fila de interpretação consulta os dois
separadamente e a resposta de conclusão é enviada ao grupo de origem do veículo. Veículos antigos criados
manualmente sem mensagens vinculadas usam o grupo principal; vínculos contraditórios geram falha
em vez de enviar ao grupo errado. Enquanto um grupo configurado por nome não estiver resolvido, o
outbox fica suspenso para evitar consumir envios destinados a um grupo indisponível. O recebimento
do outro grupo resolvido continua ativo. Em modo de dois grupos, o OCR e a associação legada não
fundem veículos de origens diferentes; se a origem for desconhecida, não fazem a fusão automática.


## Persistência da sessão

- Estado multi-device salvo em `WHATSAPP_AUTH_DIR` (padrão `.wa-auth`).
- Se a sessão salva não estiver disponível, será necessário parear novamente por QR.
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

O simulador usa a mesma ingestão do transporte real. Com interpretação por IA ativada, a
resposta HTTP confirma apenas o registro da mensagem; a criação do veículo ocorre depois, na fila
de interpretação. Sem essa opção, aplica-se o fluxo anterior de associação e OCR.

## Interpretação de mensagens com IA

A interpretação completa é opcional e usa `GEMINI_API_KEY` e
`GEMINI_INTERPRETATION_MODEL` (padrão `gemini-3.1-flash-lite`). Após aplicar as migrações,
configure `MESSAGE_INTERPRETATION_ENABLED=true` no ambiente do worker e reinicie o processo.
A ativação exige chave e uma fila de interpretação disponível; em modo real, configure o grupo
por nome ou JID. Sem grupo resolvido, o worker não processa mensagens. Com a opção desligada,
o processamento anterior continua ativo e nenhuma tarefa de IA é criada.

O processamento é assíncrono e considera somente mensagens novas recebidas com a opção ativa;
não reprocessa automaticamente o histórico. A primeira chamada à IA contém o texto ou legenda,
o fuso configurado, até 20 mensagens anteriores do mesmo grupo e, se necessário, a mensagem
citada. A imagem não é enviada nessa etapa. A IA identifica ação, placa, chassi, modelo, cor,
previsão e observações; horários relativos usam o horário da mensagem e o fuso configurado.

Se cada proposta do texto tiver uma placa válida, um chassi completo ou um final de chassi válido
de quatro a oito caracteres, presente no texto, não há análise da imagem. Caso contrário, quando
houver foto, a segunda chamada envia a imagem em alta resolução sem a legenda nem o histórico. O worker combina
o resultado visual com a ação, o horário e as observações da primeira etapa quando há uma proposta
em cada resposta. Identificações de entrada que a primeira chamada não encontra no próprio texto
são descartadas. O resultado estruturado e suas referências são validados antes da gravação.

Uma proposta de entrada válida cria um novo atendimento, mesmo que haja outro com a mesma placa ou
chassi. Um carro sem identificação, identificado apenas por final de quatro a sete caracteres,
com interpretação incerta ou sem previsão é criado com `needs_review = true`. Identificação
inválida e conclusões ambíguas geram uma pendência em **Mensagens para revisão**. Uma resposta citada de conclusão tem
prioridade para localizar o atendimento correspondente; sem citação aplicável, são considerados os
atendimentos ainda não concluídos. Uma conclusão recebida não enfileira outro aviso e cancela envios
pendentes ou falhos; pedidos já em envio podem não ser canceláveis.

Confirmações curtas como `Pronto`, quando citam uma mensagem, usam esse vínculo diretamente.
Pedidos como `0789 finalizar para entrega` criam um atendimento com revisão da identificação parcial.
Legendas `Teste drive feito`, `Teste drive pronto` e `Pronto` em fotos registram serviços
concluídos no horário da mensagem. Quando não existe pedido anterior, a foto origina um
atendimento já concluído. Identificações válidas dispensam revisão por ausência desse pedido. Horários isolados em legendas de fotos, como
`10:30`, preservam os minutos informados. Identificações sugeridas pela IA devem estar presentes
no texto atual ou, para conclusões, na mensagem citada. Horários e datas não servem como chassi.
Os avisos enviados pelo próprio worker ficam fora da ingestão local. A revisão manual limita
as opções ao grupo de origem, e avisos cancelados por confirmação recebida ficam sem reenvio.

As tarefas usam até cinco tentativas; falhas definitivas podem ser reenfileiradas na tela. Áudios e
outros tipos não são interpretados. No simulador, a resposta HTTP confirma o registro da mensagem,
não o resultado da IA. Quando a interpretação está ativa, o OCR antigo não roda em paralelo para
a mesma ingestão. A leitura visual e a interpretação de horários podem falhar; não se deve inferir
que uma placa ou chassi existe apenas porque o processamento terminou.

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

O botão **Pronto sem avisar**, disponível na fila e nos detalhes do veículo, registra a conclusão
e seu horário com o status **Envio não necessário**. A operação funciona também para carros
sem foto ou identificação e registra a escolha no histórico do atendimento.


- Ao marcar um veículo como pronto pela aplicação, a transição e a criação do item no outbox são
  atômicas, com chave de idempotência por veículo.
- Quando há foto e mensagem original citável, o corpo é `Pronto` e o envio tenta citar a mensagem.
  Caso não haja uma foto citável, usa `Pronto: <identificador>` sem citação, preferindo o final do
  chassi, depois o chassi completo e a placa. Sem foto citável nem identificador, a conclusão é
  recusada até que haja identificação.
- Se a citação falhar em modo real por erro relacionado a ela, o worker tenta uma vez sem citação e
  registra `quoted:false`. O resultado fica em `whatsapp_outbox` e `vehicle_events`.
- Uma confirmação de conclusão **recebida** no grupo é tratada pela interpretação de mensagens;
  ela não gera outro `Pronto`, evitando resposta em cadeia.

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

O worker oferece `GET /health` em um servidor independente do simulador. Por padrão ele escuta em
`127.0.0.1:8789`; `HEALTH_HOST` e `HEALTH_PORT` são configuráveis. Mantenha o endpoint restrito
à máquina ou à rede privada. É um liveness check do processo, não uma verificação
de conectividade com o Supabase.
