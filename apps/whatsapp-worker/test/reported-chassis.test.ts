import { expect, it, vi } from 'vitest';
import { buildInterpretationRequest, interpretWithGemini } from '../src/message-interpretation.js';

const input = {
  message: { key: 'current', body: 'Chassi: VD0662334 - lavagem de entrega sexta às 14:00', quotedKey: null, timestamp: '2026-11-09T15:38:18Z' },
  context: [], image: { mimeType: 'image/jpeg', data: 'photo' }, timezone: 'America/Sao_Paulo',
};
const proposal = { action: 'upsert', plate: null, vin: 'VD0662334', vinSuffix: null, model: null, color: null, notes: 'lavagem de entrega', predictedDeliveryAt: '2026-11-13T14:00:00-03:00', sourceMessageKeys: ['current'], uncertain: false };

it('preserva o chassi explícito de nove caracteres sem pedir outra leitura da foto', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vehicles: [proposal], uncertain: false }) }] } }] }));
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, input);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(result.interpretation.vehicles[0]).toMatchObject({ vin: 'VD0662334', vinSuffix: 'D0662334', uncertain: false });
});

it('orienta a IA a preservar o código informado em vez de completar ou truncar o VIN', () => {
  const instruction = JSON.stringify(buildInterpretationRequest(input).contents[0]?.parts[0]);
  expect(instruction).toContain('9 a 16');
  expect(instruction).toContain('não corte');
});

it('não aceita código que não está presente na mensagem', async () => {
  const fetcher: typeof fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vehicles: [proposal], uncertain: false }) }] } }] });
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { ...input, image: undefined, message: { ...input.message, body: 'Entregar sexta às 14:00' } });
  expect(result.interpretation.vehicles[0]).toMatchObject({ vin: null, uncertain: true });
});

it('guarda o VIN inteiro do texto mesmo se o modelo retornar somente cinco caracteres', async () => {
  const fetcher: typeof fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ vehicles: [{ ...proposal, vin: null, vinSuffix: '30171' }], uncertain: false }) }] } }] });
  const result = await interpretWithGemini({ apiKey: 'test', model: 'test', fetcher }, { ...input, message: { ...input.message, body: 'Chassi: LVUGTBHD6VD030171 - entregar sexta às 14:00' } });
  expect(result.interpretation.vehicles[0]).toMatchObject({ vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171' });
});
