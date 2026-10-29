import { describe, expect, it } from 'vitest';
import {
  mapBusinessSettings,
  mapConnectionState,
  mapOutboxItem,
  mapVehicle,
  mapVehicleEvent,
} from '@/lib/mappers';

const vehicleRow = {
  id: 'v1',
  plate: 'ABC1D23',
  plate_raw: 'abc1d23',
  plate_status: 'confirmed' as const,
  vin: null,
  vin_suffix: null,
  model: null,
  color: null,
  photo_message_id: 'm1',
  photo_path: 'photos/abc.jpg',
  employee_id: 'e1',
  employee_name: 'João',
  received_at: '2026-10-16T12:00:00.000Z',
  predicted_delivery_at: '2026-10-16T15:00:00.000Z',
  washing_started_at: null,
  completed_at: null,
  status: 'waiting' as const,
  original_message_key: 'key-1',
  ocr_confidence: '0.850',
  whatsapp_send_status: 'pending',
  needs_review: true,
  notes: 'observação',
  created_at: '2026-10-16T12:00:01.000Z',
  updated_at: '2026-10-16T12:00:02.000Z',
};

describe('mapVehicle', () => {
  it('converte datas e nomes snake_case para camelCase', () => {
    const vehicle = mapVehicle(vehicleRow);
    expect(vehicle.id).toBe('v1');
    expect(vehicle.plate).toBe('ABC1D23');
    expect(vehicle.photoMessageId).toBe('m1');
    expect(vehicle.receivedAt).toBeInstanceOf(Date);
    expect(vehicle.receivedAt.toISOString()).toBe('2026-10-16T12:00:00.000Z');
    expect(vehicle.predictedDeliveryAt?.toISOString()).toBe('2026-10-16T15:00:00.000Z');
    expect(vehicle.employeeName).toBe('João');
    expect(vehicle.needsReview).toBe(true);
  });

  it('converte ocr_confidence numérico e preserva nulos', () => {
    const withString = mapVehicle(vehicleRow);
    expect(withString.ocrConfidence).toBe(0.85);
    const empty = mapVehicle({
      ...vehicleRow,
      ocr_confidence: null,
      predicted_delivery_at: null,
      photo_path: null,
      employee_id: null,
    });
    expect(empty.ocrConfidence).toBeNull();
    expect(empty.predictedDeliveryAt).toBeNull();
    expect(empty.photoPath).toBeNull();
    expect(empty.employeeId).toBeNull();
  });

  it('converte ocr_confidence quando já vem como número', () => {
    const vehicle = mapVehicle({ ...vehicleRow, ocr_confidence: 0.5 });
    expect(vehicle.ocrConfidence).toBe(0.5);
  });
});

describe('mapBusinessSettings', () => {
  it('converte todos os campos', () => {
    const workingDays = [1, 2, 3];
    const settings = mapBusinessSettings({
      id: true,
      business_name: 'Quality 10',
      timezone: 'America/Sao_Paulo',
      working_days: workingDays,
      workday_hours: 8,
      association_window_minutes: 15,
      delivery_warning_minutes: 30,
      low_ocr_confidence: '0.75',
      whatsapp_group_jid: null,
      whatsapp_mode: 'simulation',
      updated_at: null,
    });
    expect(settings.businessName).toBe('Quality 10');
    expect(settings.workingDays).toEqual([1, 2, 3]);
    expect(settings.workingDays).not.toBe(workingDays);
    expect(settings.lowOcrConfidence).toBe(0.75);
    expect(settings.whatsappGroupJid).toBeNull();
    expect(settings.updatedAt).toBeNull();
  });
});

describe('mapConnectionState', () => {
  it('mapeia datas opcionais', () => {
    const state = mapConnectionState({
      id: true,
      mode: 'real',
      status: 'connected',
      last_connected_at: '2026-10-16T10:00:00.000Z',
      last_error: null,
      updated_at: '2026-10-16T10:00:00.000Z',
    });
    expect(state.mode).toBe('real');
    expect(state.status).toBe('connected');
    expect(state.lastConnectedAt?.toISOString()).toBe('2026-10-16T10:00:00.000Z');
  });
});

describe('mapOutboxItem', () => {
  it('converte contadores e datas', () => {
    const item = mapOutboxItem({
      id: 'o1',
      vehicle_id: 'v1',
      kind: 'ready_reply',
      quoted_message_key: 'key-1',
      body: 'Pronto',
      status: 'failed',
      attempts: 2,
      max_attempts: 5,
      idempotency_key: 'ready_reply:v1',
      last_error: 'timeout',
      requested_at: '2026-10-16T12:00:00.000Z',
      sent_at: null,
      created_at: '2026-10-16T12:00:00.000Z',
      updated_at: '2026-10-16T12:00:00.000Z',
    });
    expect(item.vehicleId).toBe('v1');
    expect(item.maxAttempts).toBe(5);
    expect(item.lastError).toBe('timeout');
    expect(item.sentAt).toBeNull();
  });
});

describe('mapVehicleEvent', () => {
  it('preserva payload e trata payload ausente', () => {
    const event = mapVehicleEvent({
      id: 'ev1',
      vehicle_id: 'v1',
      type: 'status_changed',
      payload: { from: 'waiting', to: 'ready' },
      actor_id: 'u1',
      created_at: '2026-10-16T12:00:00.000Z',
    });
    expect(event.payload).toEqual({ from: 'waiting', to: 'ready' });
    const empty = mapVehicleEvent({
      id: 'ev2',
      vehicle_id: 'v1',
      type: 'custom',
      payload: null,
      actor_id: null,
      created_at: '2026-10-16T12:00:00.000Z',
    });
    expect(empty.payload).toEqual({});
  });
});
