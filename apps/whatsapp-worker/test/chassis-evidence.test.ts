import { expect, it } from 'vitest';
import { preserveTextChassis, mostCompleteChassis } from '../src/chassis-evidence.js';

it('recupera o VIN inteiro quando a IA sugere somente seu final', () => {
  expect(preserveTextChassis({ vin: null, vinSuffix: '30171' }, 'Chassi: LVUGTBHD6VD030171')).toEqual({ vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171', uncertain: false });
});

it('preserva nove e oito caracteres fornecidos em vez de um final menor', () => {
  expect(preserveTextChassis({ vin: null, vinSuffix: '62334' }, 'Chassi: VD0662334')).toEqual({ vin: 'VD0662334', vinSuffix: 'D0662334', uncertain: false });
  expect(preserveTextChassis({ vin: null, vinSuffix: '6293' }, 'Chassi: VC016293')).toEqual({ vin: null, vinSuffix: 'VC016293', uncertain: false });
});

it('não escolhe entre códigos diferentes com o mesmo final nem inventa caracteres', () => {
  expect(preserveTextChassis({ vin: null, vinSuffix: '6293' }, 'Chassi VC016293 ou VD016293')).toEqual({ vin: null, vinSuffix: '6293', uncertain: true });
  expect(preserveTextChassis({ vin: null, vinSuffix: '6293' }, 'final 6293')).toEqual({ vin: null, vinSuffix: '6293', uncertain: false });
});

it('conserva a leitura mais completa entre texto e imagem e sinaliza conflitos', () => {
  expect(mostCompleteChassis({ vin: null, vinSuffix: 'VD030171' }, { vin: 'LVUGTBHD6VD030171', vinSuffix: null })).toEqual({ vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171', uncertain: false });
  expect(mostCompleteChassis({ vin: 'LVUGTBHD6VD030171', vinSuffix: null }, { vin: null, vinSuffix: '30171' })).toEqual({ vin: 'LVUGTBHD6VD030171', vinSuffix: 'VD030171', uncertain: false });
  expect(mostCompleteChassis({ vin: null, vinSuffix: 'VC016293' }, { vin: null, vinSuffix: 'VD016293' }).uncertain).toBe(true);
});

it('preserva código numérico explicitamente informado sem confundi-lo com telefone', () => {
  expect(preserveTextChassis({ vin: null, vinSuffix: '62334' }, 'Chassi: 100662334')).toEqual({ vin: '100662334', vinSuffix: '00662334', uncertain: false });
  expect(preserveTextChassis({ vin: null, vinSuffix: '62334' }, '100662334')).toEqual({ vin: '100662334', vinSuffix: '00662334', uncertain: false });
  expect(preserveTextChassis({ vin: null, vinSuffix: '62334' }, 'Final 62334, telefone 100662334')).toEqual({ vin: null, vinSuffix: '62334', uncertain: false });
});
