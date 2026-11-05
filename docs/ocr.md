# OCR de placas e chassi

## Dois fluxos distintos

Com `MESSAGE_INTERPRETATION_ENABLED=true`, o worker interpreta a mensagem com Gemini em duas etapas:
primeiro o texto e, quando necessário, a foto. Esse fluxo não enfileira o OCR anterior em paralelo
para a mesma mensagem. Para regras de prioridade, final parcial e conclusão, veja
[Interpretação de mensagens com IA](whatsapp.md#interpretação-de-mensagens-com-ia).

O pipeline abaixo descreve os jobs de OCR usados pelo fluxo sem interpretação de mensagens e por
jobs manuais existentes. O cadastro manual pelo painel foi desativado. O pipeline é independente de
`GEMINI_INTERPRETATION_MODEL`.

## Pipeline de OCR

1. **Validação no serviço HTTP** — valida base64 e limite de tamanho (`OCR_MAX_BYTES`, padrão
   10 MiB); esse limite é do `apps/ocr-service`, não um limite global do worker.
2. **Pré-processamento do Tesseract** (`packages/shared/src/ocr/preprocess.ts`, via `sharp`) — rotação EXIF,
   redimensionamento, detecção heurística de regiões de placa, recortes-ancla por contraste e
   recortes guiados pela faixa azul Mercosul com deskew. Mantém também os candidatos clássicos:
   original, cinza+sharpen, limiar de binarização e faixas central/inferior.
3. **Leitura principal (IA)** — `GeminiOcrEngine` (`OCR_MODE=gemini`, padrão) envia a foto inteira
   ao Gemini e recebe, numa única resposta JSON, a placa e o chassi. A IA não recebe recorte.
4. **Reserva (`tesseract.js`)** — motor embutido (WASM, sem Tesseract do sistema), com charset
   `A–Z0–9`. Entra só quando a API do Gemini falha (erro, limite, rede) ou não há `GEMINI_API_KEY`.
   Se a IA responder sem placa, o Tesseract **não** é consultado. Não lê chassi.
5. **Interpretação** (`plate-interpret.ts`) — normaliza ruído, corrige confusões comuns
   (`O↔0`, `I/L↔1`, `S↔5`…) e valida o padrão:
   - Mercosul: `ABC1D23`
   - Antiga: `ABC1234`
   - Código de estoque: `VD665965` (2 letras + 6 dígitos)
6. **Confiança** — placa só é retornada quando um padrão válido é encontrado; caso contrário:
   `plate: null`. O motor não deve inventar placa, mas uma leitura incorreta ainda pode ter formato
   válido. Com o Tesseract, a confiança combina a leitura das palavras
   com o nº de correções aplicadas (máx. 2).
7. **Aplicação no worker** — placa e chassi só são aceitos como identificadores quando a
   confiança de cada leitura atinge `business_settings.low_ocr_confidence` (padrão 0,75).
   Resultados não aceitos, dados conflitantes e correspondências ambíguas podem exigir revisão;
   uma placa já confirmada pelo operador não é substituída. Formato válido não garante leitura correta.

## Chassi (VIN)

- **Chassi completo:** 17 caracteres, sem as letras I, O e Q. O dígito da posição 9 é verificado
  pela norma ISO 3779. Leitura com dígito inválido é descartada (`vin: null`): nunca se inventa um
  caractere.
- **Sufixo no OCR:** o motor Gemini de OCR aceita os últimos oito caracteres (ex.: `VD665965`),
  com letras e pelo menos quatro dígitos. O fluxo de interpretação de mensagens é diferente:
  aceita finais de quatro a oito caracteres; finais menores que oito ficam marcados para revisão.
- **Casamento no job de OCR:** chassi completo > sufixo > placa. Se mais de um veículo casar no
  mesmo nível, o sistema não funde e marca revisão.
- **Fusão no job de OCR:** quando a foto identifica um único veículo existente, a foto e seus
  vínculos podem migrar para ele (`merge_vehicle_into`) e o veículo temporário é removido. No
  fluxo de interpretação de mensagens, entradas novas criam atendimentos separados.

## Contrato do serviço HTTP (`apps/ocr-service`)

```
GET  /health          → { status: "ok", engine }
POST /ocr/plate       ← { imageBase64: "<base64>" }
                      → { plate, confidence, format, rawText, engine, candidates }
Erros: 400 (corpo/base64 inválido), 413 (imagem ou payload maior que o limite), 500 (falha do motor)
```

O worker usa `OCR_MODE=gemini` (padrão), `internal` (tesseract.js) ou `service` (este contrato). O
contrato é estável: outro motor (ex.: Python/OpenCV, API de terceiros) pode ser plugado depois.
O contrato HTTP lê só a placa; leitura de chassi depende do motor Gemini no worker.

## Substituindo o motor

1. Implemente a interface `OcrEngine` (`recognize(image: Buffer): Promise<OcrResult>`) em
   `packages/shared/src/ocr/engine.ts` (ou em um serviço HTTP compatível com o contrato acima).
2. Registre em `makeOcrEngine`/`createOcrEngine` do worker.
3. Mantenha a semântica: `plate: null` quando não reconhecer; `confidence` em `[0,1]`.

Os modelos/idiomas do Tesseract.js são baixados em runtime pela biblioteca (`tessdata_fast`); em
ambientes sem internet, configure `langPath`/cache local conforme a documentação do tesseract.js.

Ao hospedar o serviço separadamente, configure `OCR_HOST=0.0.0.0` para aceitar tráfego da rede
privada do provedor. O endpoint não implementa autenticação; não o exponha publicamente. O limite de
corpo HTTP é calculado a partir de `OCR_MAX_BYTES` para comportar a imagem codificada em base64.

## Limites conhecidos

- Fotos muito escuras, ângulos extremos ou placas sujas reduzem a acurácia — daí a revisão
  obrigatória em baixa confiança.
- O detector de região é heurístico (recortes candidatos), não um modelo de detecção treinado.
- O Tesseract tem baixa taxa de acerto em vidro refletivo, por isso a IA é a leitura principal.
- A IA pode errar caracteres; o dígito verificador do chassi filtra boa parte desses erros, mas não
  todos (sufixos não têm verificação). A validação por dígito descrita acima é do OCR Gemini;
  na interpretação de mensagens o banco valida o formato, sem verificar o dígito ISO 3779.
- A extração de horários de texto (`delivery-time.ts`) cobre formatos comuns em pt-BR
  (`16h30`, `16:30`, `às 16h`, `16.30`); mensagens com formato incomum ficam sem previsão e
  entram na fila de revisão.
