import type { VehicleStatus } from '@quality10/shared';
import { statusLabel } from '@/lib/format';
import { cn } from 'cn';

const STATUS_DOT: Record<VehicleStatus, string> = {
  waiting: 'bg-neutral-emphasis',
  washing: 'bg-neutral-emphasis',
  ready: 'bg-success',
  processing_error: 'bg-danger',
};

const STATUS_TEXT: Record<VehicleStatus, string> = {
  waiting: 'text-fg-muted',
  washing: 'text-fg-muted',
  ready: 'text-success',
  processing_error: 'text-danger',
};

interface StatusDotProps {
  status: VehicleStatus;
  withLabel?: boolean;
  className?: string;
}

export function StatusDot({ status, withLabel = true, className }: StatusDotProps) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[status])} aria-hidden />
      {withLabel ? (
        <span className={cn('text-xs font-medium', STATUS_TEXT[status])}>{statusLabel(status)}</span>
      ) : null}
    </span>
  );
}
