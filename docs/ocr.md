# OCR de placas

## Pipeline

1. **Validação** — formato de imagem e limite de tamanho (`OCR_MAX_BYTES`, padrão 10 MB).
2. **Pré-processamento** (`packages/shared/src/ocr/preprocess.ts`, via `sharp`) — rotação EXIF,
   redimensionamento, detecção heurística de regiões de placa, recortes-ancla por contraste e
   recortes guiados pela faixa azul Mercosul com deskew. Mantém também os candidatos clássicos:
   original, cinza+sharpen, limiar de binarização e faixas central/inferior.
3. **OCR** — `tesseract.js` (WASM; não exige Tesseract do sistema) com charset `A–Z0–9`; usa modos
   de segmentação de linha/bloco para recortes e modo automático para imagens/faixas amplas.
4. **Interpretação** (`plate-interpret.ts`) — normaliza ruído, corrige confusões comuns
   (`O↔0`, `I/L↔1`, `S↔5`…) e valida o padrão:
   - Mercosul: `ABC1D23`
   - Antiga: `ABC1234`
5. **Confiança** — combina a confiança do Tesseract com o nº de correções aplicadas (máx. 2).
   Placa só é retornada quando um padrão válido é encontrado; caso contrário: `plate: null`
   (**nunca inventa placa**).
6. **Revisão manual** — se `confidence < business_settings.low_ocr_confidence` (padrão 0.75), o
   veículo recebe `needs_review = true`. Formato válido não significa placa correta: a confirmação
   é sempre do operador.

## Contrato do serviço HTTP (`apps/ocr-service`)

```
GET  /health          → { status: "ok", engine }
POST /ocr/plate       ← { imageBase64: "<base64>" }
                      → { plate, confidence, format, rawText, engine, candidates }
Erros: 400 (corpo/base64 inválido), 413 (imagem ou payload maior que o limite), 500 (falha do motor)
```

O worker usa `OCR_MODE=internal` (motor embutido) ou `OCR_MODE=service` (este contrato). O
contrato é estável: outro motor (ex.: Python/OpenCV, API de terceiros) pode ser plugado depois.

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
- A extração de horários de texto (`delivery-time.ts`) cobre formatos comuns em pt-BR
  (`16h30`, `16:30`, `às 16h`, `16.30`); mensagens com formato incomum ficam sem previsão e
  entram na fila de revisão.
