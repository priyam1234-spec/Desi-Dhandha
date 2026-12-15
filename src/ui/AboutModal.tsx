import {
  AUTHOR_LINKS,
  AUTHOR_NAME,
  GAME_DESCRIPTION,
  GAME_NAME,
  GAME_VERSION,
  THIRD_PARTY_CREDITS,
} from '../config/credits.ts';
import { Modal } from './Modal.tsx';
import { ChaosGuideList } from './ChaosGuide.tsx';

export function AboutModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="About">
      <div className="space-y-5 text-sm leading-6 text-ink/80">
        <div>
          <p className="font-signboard text-xl leading-tight text-cream">{GAME_NAME}</p>
          <p className="mt-1 text-xs leading-5 text-ink/60">Version {GAME_VERSION}</p>
          <p className="mt-3">{GAME_DESCRIPTION}</p>
          <p className="mt-3 text-xs leading-5 text-ink/60">
            An independent board game inspired by Indian cities.
          </p>
        </div>

        <section aria-labelledby="about-author-title">
          <h3 id="about-author-title" className="text-xs font-bold uppercase tracking-[0.18em] text-gold">
            Author
          </h3>
          <p className="mt-2">
            Made by <span className="font-semibold text-ink">{AUTHOR_NAME}</span>
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {AUTHOR_LINKS.map((link) => (
              <li key={link.url}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ghost inline-flex min-h-11 items-center px-4 text-sm"
                >
                  {link.label}
                  <span aria-hidden="true" className="ml-1 text-xs">
                    ↗
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="about-chaos-title">
          <h3 id="about-chaos-title" className="text-xs font-bold uppercase tracking-[0.18em] text-gold">
            Chaos events
          </h3>
          <p className="mt-2 text-ink/70">
            Every twist that can ambush a round, generated from the same definitions the engine uses.
          </p>
          <div className="mt-3">
            <ChaosGuideList />
          </div>
        </section>

        <section aria-labelledby="about-assets-title">
          <h3 id="about-assets-title" className="text-xs font-bold uppercase tracking-[0.18em] text-gold">
            Third-party assets &amp; licenses
          </h3>
          <p className="mt-2 text-xs leading-5 text-ink/60">
            Libraries, fonts, sounds and icons used by this game. The game code and original assets are Copyright (c)
            2026 {AUTHOR_NAME}.
          </p>
          <ul className="mt-3 divide-y divide-white/10 rounded-xl border border-white/10 bg-black/20">
            {THIRD_PARTY_CREDITS.map((item) => (
              <li key={item.name} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  <span className="font-semibold text-ink">{item.name}</span>{' '}
                  <span className="text-xs text-ink/60">{item.detail}</span>
                </span>
                <span className="shrink-0 text-right text-xs text-ink/60">{item.license}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-5 text-ink/60">Built with Vite, TypeScript and Tailwind CSS.</p>
        </section>
      </div>
    </Modal>
  );
}
