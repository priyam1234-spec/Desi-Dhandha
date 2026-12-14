import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal.tsx';
import { trackEvent } from '../utils/analytics.ts';

const COPIED_MS = 1500;

export function buildInviteLink(code: string, origin: string): string {
  return `${origin.replace(/\/$/, '')}/?room=${code}`;
}

export function buildWhatsAppUrl(code: string, link: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`Join my Desi Dhandha room ${code}: ${link}`)}`;
}

async function copyText(text: string): Promise<boolean> {
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (copied) return true;

  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(area);
  }
  return copied;
}

function IconBase({ className = 'h-[18px] w-[18px] shrink-0', children }: { className?: string; children: React.ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function ShareIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
      <polyline points="16 6 12 2 8 6" />
      <line x1="12" y1="2" x2="12" y2="15" />
    </IconBase>
  );
}

export function CopyIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </IconBase>
  );
}

export function CheckIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <polyline points="20 6 9 17 4 12" />
    </IconBase>
  );
}

export function ChatIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </IconBase>
  );
}

export function CloseIcon({ className }: { className?: string }) {
  return (
    <IconBase className={className}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </IconBase>
  );
}

export type InviteButtonVariant = 'primary' | 'header' | 'link';

export function InviteButton({
  code,
  variant = 'primary',
  className = '',
}: {
  code: string;
  variant?: InviteButtonVariant;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [canShare] = useState(() => typeof navigator !== 'undefined' && 'share' in navigator);
  const copiedTimer = useRef<number | null>(null);

  const link = buildInviteLink(code, typeof window !== 'undefined' ? window.location.origin : '');

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const close = () => setOpen(false);

  const copyLink = async () => {
    const ok = await copyText(link);
    if (!ok) return;
    trackEvent('invite_shared', { method: 'copy' });
    setLinkCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setLinkCopied(false), COPIED_MS);
  };

  const shareInvite = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      void copyLink();
      return;
    }
    try {
      await navigator.share({
        title: `Join room ${code}`,
        text: `Join my Desi Dhandha room: ${code}`,
        url: link,
      });
      trackEvent('invite_shared', { method: 'share' });
      close();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) void copyLink();
    }
  };

  const triggerClass =
    variant === 'primary'
      ? `btn-primary min-h-12 px-5 text-base ${className}`
      : `btn-ghost min-h-11 px-3 text-sm ${className}`;

  return (
    <>
      <button
        type="button"
        className={triggerClass}
        aria-haspopup="dialog"
        aria-label={variant === 'header' ? 'Invite friends' : undefined}
        onClick={() => {
          trackEvent('invite_opened');
          setOpen(true);
        }}
      >
        <ShareIcon />
        {variant === 'primary' || variant === 'link' ? (
          'Invite friends'
        ) : (
          <span className="hidden sm:inline">Invite</span>
        )}
      </button>

      <Modal
        open={open}
        onClose={close}
        title="Invite friends"
        footer={
          <button type="button" className="btn-ghost min-h-12 w-full px-4 sm:w-auto" onClick={close}>
            <CloseIcon />
            Close
          </button>
        }
      >
        <div className="space-y-4">
          <p className="text-sm leading-6 text-ink/75">Friends can join with the link or the code.</p>

          <div className="flex flex-col gap-2">
            {canShare ? (
              <button type="button" className="btn-primary min-h-12 w-full px-4" onClick={() => void shareInvite()}>
                <ShareIcon />
                Share…
              </button>
            ) : null}
            <a
              className="btn-whatsapp min-h-12 w-full px-4"
              href={buildWhatsAppUrl(code, link)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackEvent('invite_shared', { method: 'whatsapp' })}
            >
              <ChatIcon />
              WhatsApp
            </a>
            <button type="button" className="btn-ghost min-h-12 w-full px-4" onClick={() => void copyLink()}>
              {linkCopied ? (
                <>
                  <CheckIcon />
                  Copied
                </>
              ) : (
                <>
                  <CopyIcon />
                  Copy link
                </>
              )}
            </button>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink/60">Room code</p>
            <p className="mt-1 font-signboard text-4xl leading-tight tracking-[0.18em] text-gold">{code}</p>
            <p className="mt-1 text-xs leading-5 text-ink/60">Read this code out loud or share it with friends.</p>
          </div>

          <div>
            <p className="text-xs font-semibold text-ink/70">Invite link</p>
            <p className="mt-1 select-all break-all rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm leading-6 text-ink/85">
              {link}
            </p>
          </div>
        </div>
      </Modal>
    </>
  );
}
