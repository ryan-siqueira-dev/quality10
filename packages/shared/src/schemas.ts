import { z } from 'zod';
import { isValidPlate } from './plate.js';
import {
  CONNECTION_STATUSES,
  JOB_STATUSES,
  JOB_TYPES,
  MESSAGE_KINDS,
  OUTBOX_STATUSES,
  PLATE_STATUSES,
  USER_ROLES,
  VEHICLE_STATUSES,
  WHATSAPP_MODES,
} from './types.js';

export const vehicleStatusSchema = z.enum(VEHICLE_STATUSES);
export const plateStatusSchema = z.enum(PLATE_STATUSES);
export const messageKindSchema = z.enum(MESSAGE_KINDS);
export const outboxStatusSchema = z.enum(OUTBOX_STATUSES);
export const jobTypeSchema = z.enum(JOB_TYPES);
export const jobStatusSchema = z.enum(JOB_STATUSES);
export const userRoleSchema = z.enum(USER_ROLES);
export const connectionStatusSchema = z.enum(CONNECTION_STATUSES);
export const whatsappModeSchema = z.enum(WHATSAPP_MODES);

export const plateInputSchema = z
  .string()
  .trim()
  .max(32, 'Placa inválida')
  .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  .refine((v) => isValidPlate(v), {
    message: 'Formato inválido (placa: ABC1D23/ABC1234 ou código: VB518313)',
  });

export const statusChangeSchema = z.object({
  status: vehicleStatusSchema,
  washingStartedAt: z.string().datetime({ offset: true }).optional(),
  completedAt: z.string().datetime({ offset: true }).optional(),
});

export const plateCorrectionSchema = z.object({
  plate: plateInputSchema,
});

export const vehicleNotesSchema = z.object({
  notes: z.string().trim().max(2000).optional(),
  employeeId: z.string().uuid().nullable().optional(),
  employeeName: z.string().trim().max(80).nullable().optional(),
  predictedDeliveryAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const businessSettingsInputSchema = z.object({
  businessName: z.string().trim().min(1).max(120),
  timezone: z.string().trim().min(1).max(64),
  workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  workdayHours: z.number().int().min(1).max(24),
  associationWindowMinutes: z.number().int().min(1).max(240),
  deliveryWarningMinutes: z.number().int().min(1).max(720),
  lowOcrConfidence: z.number().min(0).max(1),
  whatsappGroupJid: z.string().trim().max(120).nullable(),
  whatsappMode: whatsappModeSchema,
});

export const reportPeriodSchema = z.enum(['daily', 'weekly', 'monthly', 'semester']);

export const reportQuerySchema = z.object({
  period: reportPeriodSchema,
  anchor: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export const queueFilterSchema = z.object({
  status: vehicleStatusSchema.optional(),
  plate: z.string().trim().max(20).optional(),
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  needsReview: z.coerce.boolean().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
});

export const signupSchema = loginSchema.extend({
  fullName: z.string().trim().max(120).optional(),
});

export const simulateMessageSchema = z.object({
  senderName: z.string().trim().min(1).max(80),
  body: z.string().trim().max(1000).optional(),
  kind: messageKindSchema.default('text'),
  deliveryTime: z
    .string()
    .regex(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/)
    .optional(),
  plate: z.string().trim().max(8).optional(),
  imageBase64: z.string().max(14_000_000).optional(),
});

export type BusinessSettingsInput = z.infer<typeof businessSettingsInputSchema>;
export type QueueFilterInput = z.infer<typeof queueFilterSchema>;
export type ReportQueryInput = z.infer<typeof reportQuerySchema>;
export type SimulateMessageInput = z.infer<typeof simulateMessageSchema>;
export type StatusChangeInput = z.infer<typeof statusChangeSchema>;
export type PlateCorrectionInput = z.infer<typeof plateCorrectionSchema>;
