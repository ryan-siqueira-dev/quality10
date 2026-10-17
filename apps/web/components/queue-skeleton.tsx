import { Skeleton } from '@/components/ui/skeleton';

export function QueueSkeleton() {
  return (
    <div className="overflow-hidden rounded-md border border-border bg-card shadow-[var(--shadow-resting)]">
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
        >
          <Skeleton className="size-2 rounded-full" />
          <div className="flex min-w-40 flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="h-7 w-28" />
        </div>
      ))}
    </div>
  );
}
