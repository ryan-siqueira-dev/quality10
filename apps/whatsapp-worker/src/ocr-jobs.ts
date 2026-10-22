import { normalizePlate } from '@quality10/shared';
import type { OcrEngine } from '@quality10/shared/node';
import { z } from 'zod';
import { PHOTO_BUCKET, type JobRecord, type WorkerDb } from './db.js';
import { errorMessage, type Logger } from './logger.js';

const ocrJobPayloadSchema = z.object({
  messageId: z.string().min(1),
  mediaPath: z.string().min(1),
});

const MAX_ERROR_LENGTH = 500;

export async function processOcrJob(
  db: WorkerDb,
  job: JobRecord,
  engine: OcrEngine,
  logger: Logger,
): Promise<void> {
  try {
    const payload = ocrJobPayloadSchema.parse(job.payload);
    const image = await db.downloadStorage(PHOTO_BUCKET, payload.mediaPath);
    const result = await engine.recognize(image);
    const settings = await db.getBusinessSettings();
    const vehicle = await db.findVehicleByPhotoMessageId(payload.messageId);
    const plateLocked = vehicle?.plateStatus === 'confirmed';
    const accepted = result.plate !== null && result.confidence >= settings.lowOcrConfidence;

    if (plateLocked) {
      await db.completeJob(job.id, {
        plate: result.plate,
        confidence: result.confidence,
        engine: result.engine,
        accepted: false,
        skipped: 'plate_already_confirmed',
        rawText: result.rawText.slice(0, 500),
        candidates: result.candidates.slice(0, 8).map((c) => ({
          label: c.label,
          confidence: c.confidence,
          text: c.text.slice(0, 200),
        })),
        vehicleId: vehicle?.id ?? null,
      });
      logger.info('ocr_job_skipped_confirmed_plate', { jobId: job.id, vehicleId: vehicle?.id });
      return;
    }

    if (accepted) {
      if (vehicle) {
        await db.updateVehicle(vehicle.id, {
          plate: normalizePlate(result.plate ?? ''),
          plateRaw: result.plate,
          plateStatus: 'ocr',
          ocrConfidence: result.confidence,
          needsReview: false,
        });
      }
    } else if (vehicle) {
      if (result.plate !== null) {
        // Mesmo abaixo do limiar, guarda a placa (com revisão) em vez de descartá-la.
        await db.updateVehicle(vehicle.id, {
          plate: normalizePlate(result.plate),
          plateRaw: result.plate,
          plateStatus: 'needs_review',
          ocrConfidence: result.confidence,
          needsReview: true,
        });
      } else {
        await db.updateVehicle(vehicle.id, {
          needsReview: true,
          ocrConfidence: result.confidence,
        });
      }
    }

    await db.completeJob(job.id, {
      plate: result.plate,
      confidence: result.confidence,
      engine: result.engine,
      accepted,
      rawText: result.rawText.slice(0, 500),
      candidates: result.candidates.slice(0, 8).map((c) => ({
        label: c.label,
        confidence: c.confidence,
        text: c.text.slice(0, 200),
      })),
      vehicleId: vehicle?.id ?? null,
    });
    logger.info('ocr_job_done', {
      jobId: job.id,
      accepted,
      confidence: result.confidence,
      hasPlate: result.plate !== null,
    });
  } catch (error) {
    const message = errorMessage(error).slice(0, MAX_ERROR_LENGTH);
    await db.failJob(job.id, message);
    logger.error('ocr_job_failed', { jobId: job.id, error: message });
  }
}
