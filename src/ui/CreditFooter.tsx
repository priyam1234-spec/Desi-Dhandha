import { AUTHOR_NAME, AUTHOR_PROFILE_URL } from '../config/credits.ts';

export function CreditFooter({ className = '' }: { className?: string }) {
  return (
    <p className={`whitespace-nowrap text-center text-xs leading-5 text-ink/70 ${className}`}>
      Made by{' '}
      <a
        href={AUTHOR_PROFILE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-gold underline decoration-gold/40 underline-offset-2 transition hover:text-ink"
      >
        {AUTHOR_NAME}
      </a>
    </p>
  );
}
