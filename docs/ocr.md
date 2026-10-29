# OCR de placas

## Pipeline

1. **Validação** — formato de imagem e limite de tamanho (`OCR_MAX_BYTES`, padrão 10 MB).
2. **Pré-processamento** (`packages/shared/src/ocr/preprocess.ts`, via `sharp`) — rotação EXIF,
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
   `plate: null` (**nunca inventa placa**). Com o Tesseract, a confiança combina a leitura das palavras
   com o nº de correções aplicadas (máx. 2).
7. **Revisão manual** — se `confidence < business_settings.low_ocr_confidence` (padrão 0.75), o
   veículo recebe `needs_review = true`. Formato válido não significa placa correta: a confirmação
   é sempre do operador.

## Chassi (VIN)

- **Chassi completo:** 17 caracteres, sem as letras I, O e Q. O dígito da posição 9 é verificado
  pela norma ISO 3779. Leitura com dígito inválido é descartada (`vin: null`): nunca se inventa um
  caractere.
- **Sufixo:** o adesivo do vidro mostra só os últimos 8 caracteres (ex.: `VD665965`). Quando só o
  sufixo é legível, ele é guardado em `vehicles.vin_suffix` e serve para casar com a lista de
  entregas. O mesmo vale para a legenda da foto (ex.: `vc019144`).
- **Casamento:** chassi completo > sufixo > placa. Se mais de um veículo casar no mesmo nível, o
  sistema não funde e marca revisão.
- **Fusão:** quando a leitura de uma foto identifica um veículo que já existe (ex.: criado pela
  lista), a foto e os vínculos migram para ele (`merge_vehicle_into`) e o veículo temporário some.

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
  todos (sufixo de 8 caracteres não tem verificação).
- A extração de horários de texto (`delivery-time.ts`) cobre formatos comuns em pt-BR
  (`16h30`, `16:30`, `às 16h`, `16.30`); mensagens com formato incomum ficam sem previsão e
  entram na fila de revisão.
