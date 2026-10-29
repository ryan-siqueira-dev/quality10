export type Numeric = number | string;

export interface ProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  role: 'admin' | 'operator';
  created_at: string;
  updated_at: string;
}

export interface EmployeeRow {
  id: string;
  name: string;
  whatsapp_sender_id: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface BusinessSettingsRow {
  id: boolean;
  business_name: string;
  timezone: string;
  working_days: number[];
  workday_hours: number;
  association_window_minutes: number;
  delivery_warning_minutes: number;
  low_ocr_confidence: Numeric;
  whatsapp_group_jid: string | null;
  whatsapp_mode: 'simulation' | 'real';
  updated_at: string | null;
}

export interface ConnectionStateRow {
  id: boolean;
  mode: 'simulation' | 'real';
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  last_connected_at: string | null;
  last_error: string | null;
  updated_at: string | null;
}

export interface VehicleRow {
  id: string;
  plate: string | null;
  plate_raw: string | null;
  plate_status: 'confirmed' | 'ocr' | 'unknown' | 'needs_review';
  vin: string | null;
  vin_suffix: string | null;
  model: string | null;
  color: string | null;
  photo_message_id: string | null;
  photo_path: string | null;
  employee_id: string | null;
  employee_name: string | null;
  received_at: string;
  predicted_delivery_at: string | null;
  washing_started_at: string | null;
  completed_at: string | null;
  status: 'waiting' | 'washing' | 'ready' | 'processing_error';
  original_message_key: string | null;
  ocr_confidence: Numeric | null;
  whatsapp_send_status: string | null;
  needs_review: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppMessageRow {
  id: string;
  message_key: string;
  message_id: string | null;
  chat_jid: string;
  sender_id: string | null;
  sender_name: string | null;
  message_ts: string;
  kind: 'image' | 'text' | 'system' | 'other';
  body: string | null;
  media_path: string | null;
  quoted_message_key: string | null;
  extracted_delivery_time: string | null;
  created_at: string;
}

export interface VehicleMessageRow {
  vehicle_id: string;
  message_id: string;
  relation: 'photo' | 'delivery_time' | 'confirmation' | 'related';
  whatsapp_messages: WhatsAppMessageRow | null;
}

export interface VehicleEventRow {
  id: string;
  vehicle_id: string;
  type: string;
  payload: Record<string, unknown> | null;
  actor_id: string | null;
  created_at: string;
}

export interface OutboxRow {
  id: string;
  vehicle_id: string | null;
  kind: 'ready_reply';
  quoted_message_key: string | null;
  body: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';
  attempts: number;
  max_attempts: number;
  idempotency_key: string;
  last_error: string | null;
  requested_at: string;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProcessingJobRow {
  id: string;
  type: 'ocr' | 'associate';
  status: 'pending' | 'processing' | 'done' | 'failed';
  payload: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: string | null;
  attempts: number;
  locked_at: string | null;
  created_at: string;
  updated_at: string;
}
