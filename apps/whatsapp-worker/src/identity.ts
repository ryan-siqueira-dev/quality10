import type { VehicleIdentity, VehicleRecord } from './db.js';

export interface IdentityMatch {
  vehicle: VehicleRecord;
  ambiguous: boolean;
}

/** Chassi completo diferente identifica outro carro, mesmo que o sufixo coincida. */
function compatible(vehicle: VehicleRecord, identity: VehicleIdentity): boolean {
  return !(identity.vin && vehicle.vin && vehicle.vin !== identity.vin);
}

/**
 * Escolhe o veículo pela identificação mais forte: chassi completo, depois sufixo do
 * chassi, depois placa. Mais de um candidato no mesmo nível devolve `ambiguous`.
 */
export function pickIdentityMatch(
  vehicles: VehicleRecord[],
  identity: VehicleIdentity,
): IdentityMatch | null {
  const usable = vehicles.filter((vehicle) => compatible(vehicle, identity));
  const tiers: Array<(vehicle: VehicleRecord) => boolean> = [
    (vehicle) => identity.vin !== null && vehicle.vin === identity.vin,
    (vehicle) => identity.vinSuffix !== null && vehicle.vinSuffix === identity.vinSuffix,
    (vehicle) => identity.plate !== null && vehicle.plate === identity.plate,
  ];
  for (const matches of tiers) {
    const hits = usable.filter(matches);
    const [first] = hits;
    if (first) return { vehicle: first, ambiguous: hits.length > 1 };
  }
  return null;
}

/** In multi-group mode, merge only when all known messages have the same origin. */
export async function vehicleGroupJids(db: import('./db.js').WorkerDb, vehicle: VehicleRecord): Promise<string[]> {
  const chats = await db.getVehicleMessageChats(vehicle.id);
  if (vehicle.originalMessageKey) {
    const origin = await db.getMessageByKey(vehicle.originalMessageKey);
    if (!origin) throw new Error('origin_message_not_found');
    chats.push(origin.chatJid);
  }
  return [...new Set(chats)];
}

export async function filterIdentityCandidatesByGroup(db: import('./db.js').WorkerDb, vehicles: VehicleRecord[], chatJid: string | null): Promise<VehicleRecord[]> {
  if (!chatJid) return [];
  const matches = await Promise.all(vehicles.map(async (vehicle) => {
    const chats = await vehicleGroupJids(db, vehicle);
    return chats.length === 1 && chats[0] === chatJid ? vehicle : null;
  }));
  return matches.filter((vehicle): vehicle is VehicleRecord => vehicle !== null);
}
