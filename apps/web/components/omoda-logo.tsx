import { cn } from 'cn';

/** OMODA and JAECOO wordmark supplied for the interface. */
export function OmodaLogo({ className }: { className?: string }) {
  return (
    <span className={cn('omoda-logo', className)} role="img" aria-label="OMODA e JAECOO">
      <img src="/omoda-jaecoo.png" alt="" aria-hidden="true" />
    </span>
  );
}
