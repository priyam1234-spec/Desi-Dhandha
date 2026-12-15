import { Modal } from './Modal.tsx';

const STEPS = [
  {
    title: 'Roll and move',
    text: 'Roll both dice and move clockwise. Pass GO to collect your salary.',
  },
  {
    title: 'Buy and collect rent',
    text: 'Land on an unowned city and buy it. Land on someone else’s deed and pay rent.',
  },
  {
    title: 'Build your haveli',
    text: 'Complete a color set, then add houses and hotels. More buildings mean bigger rent.',
  },
  {
    title: 'Watch the Thana',
    text: 'Three doubles in a row send you to Thana. Pay the fine or roll for a double to get out.',
  },
  {
    title: 'Make deals',
    text: 'Trade deeds, cash and cards on your own turn. Keep an eye on what the table can afford.',
  },
  {
    title: 'Last dhandha standing',
    text: 'Bankrupt everyone else to win. If the table agrees, house rules can change the pace.',
  },
];

export function HowToPlayModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="How to play"
      footer={
        <button type="button" className="btn-primary min-h-11 w-full px-5 py-2.5" onClick={onClose}>
          Got it
        </button>
      }
    >
      <p className="text-sm leading-6 text-ink/75">
        Buy Indian cities, build havelis, dodge Income Tax and outlast the table. Here is the short version.
      </p>
      <ol className="mt-4 space-y-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold/10 text-xs font-bold text-gold"
            >
              {index + 1}
            </span>
            <div>
              <h3 className="text-sm font-bold text-ink">{step.title}</h3>
              <p className="mt-0.5 text-sm leading-6 text-ink/75">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs leading-5 text-ink/70">
        Custom table rules can allow free building, a larger sell refund or trades outside your turn. Check the lobby
        before you start.
      </p>
    </Modal>
  );
}
