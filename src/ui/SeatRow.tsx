import type { ReactNode } from 'react';

export function SeatRow({
  avatar,
  children,
  fields,
  action,
  className = '',
}: {
  avatar: ReactNode;
  children: ReactNode;
  fields?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`seat-card rounded-xl border border-white/10 bg-black/25 p-3 lg:p-2 ${className}`}>
      <span
        aria-hidden="true"
        className="seat-avatar flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-2xl"
      >
        {avatar}
      </span>

      <div className="seat-name min-w-0">{children}</div>

      {fields ? <div className="seat-fields">{fields}</div> : null}

      {action}
    </div>
  );
}
