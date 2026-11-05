import { expect, it } from 'vitest';
import { buildSimulatedBody } from '../src/simulator.js';

it('inclui dados explícitos do simulador na mensagem enviada para a IA', () => {
  expect(buildSimulatedBody({ body: 'Cliente', plate: 'ABC1D23', vin: 'LVUGTBHD6VD030171', deliveryTime: '16:30' }, true)).toBe('Cliente\nPlaca: ABC1D23\nChassi: LVUGTBHD6VD030171\nEntrega: 16:30');
  expect(buildSimulatedBody({ body: 'Cliente', plate: 'ABC1D23', deliveryTime: '16:30' }, false)).toBe('Cliente');
});
