import { Modal } from './Modal.tsx';

interface RuleSection {
  title: string;
  lead: string;
  rules: string[];
}

const SECTIONS: RuleSection[] = [
  {
    title: 'Aim and setup',
    lead: 'Start with M1,500 in Classic or M2,000 in Quick. Everyone rolls to decide who goes first, then play passes clockwise.',
    rules: [
      'In Classic, bankrupt every rival to be the last player standing.',
      'In Quick, the game ends after the agreed round limit (usually 12 rounds). Highest net worth wins; players tied on net worth, cash and property count share the win.',
    ],
  },
  {
    title: 'Roll, move and GO',
    lead: 'Roll both dice and move clockwise, then resolve the tile you land on.',
    rules: [
      'Pass or land on GO to collect M200 salary. Moving backwards never pays salary, and being sent to Thana pays nothing.',
      'Roll doubles to take another roll after resolving the tile. Three doubles in a row send you straight to Thana without resolving a tile or collecting GO.',
      'Landing on Go To Thana, or drawing a Thana card, ends your turn immediately, even if you rolled doubles.',
    ],
  },
  {
    title: 'Buy, pass or auction',
    lead: 'Land on an unowned city, railway or utility and choose whether to buy it at the listed price.',
    rules: [
      'Passing sends the deed to auction. Every solvent player, including players in Thana, may bid. Bidding opens at M10 and rises in steps of at least M10, without exceeding your cash. Quick-bid buttons add M10, M50 or M100.',
      'The auction ends 15 seconds after the latest bid by default. If nobody bids, the deed stays with the Bank and the next player to land there can buy it.',
      'While a buy/pass prompt is open, you may sell buildings or mortgage properties to raise cash, but you cannot build or unmortgage until you decide.',
    ],
  },
  {
    title: 'Rent and colour sets',
    lead: 'Rent is paid automatically when you land on a deed someone else owns.',
    rules: [
      'Owning a complete colour set doubles the base rent on unbuilt streets in that set, as long as none of them is mortgaged. Houses and hotels raise rent further.',
      'Railway rent is M25, M50, M100 or M200 depending on how many railways the owner holds. Utilities charge 4 times the dice roll with one owned, or 10 times with both.',
      'Mortgaged properties collect no rent, and an owner in Thana still gets paid. Taxes go to the Bank, or into the Chai Tapri pot when that mutator is on.',
    ],
  },
  {
    title: 'Build and sell',
    lead: 'Complete a colour set, then turn it into a rent machine with houses and hotels.',
    rules: [
      'By default you must own the full colour set with no mortgaged properties before building. You must also build evenly: only on a property tied for the fewest buildings in the set.',
      'Place up to 4 houses on a property, then upgrade to a hotel, which returns the 4 houses to the Bank. The Bank has 32 houses and 12 hotels; when they run out, nobody can build until some are sold.',
      'By default you may place only 1 house or hotel per turn. Selling buildings or mortgaging is unlimited, but selling does not restore your building allowance.',
      'You can sell buildings at any time to raise cash, at 50% of house cost by default and evenly across the set.',
    ],
  },
  {
    title: 'Mortgage and debt',
    lead: 'Property is your security when cash runs short.',
    rules: [
      'A property can be mortgaged only when no property in its colour set has buildings. You receive half its price, but it collects no rent. Unmortgaging costs the mortgage value plus 10% interest, rounded up to the next M1.',
      'Any mortgaged property in a set cancels the full-set rent bonus and blocks building on the whole set until it is unmortgaged.',
      'When you owe more than you hold, sell buildings and mortgage properties to pay. If even selling everything cannot cover the debt, you go bankrupt: assets go to your creditor, or back to the Bank to be auctioned.',
    ],
  },
  {
    title: 'Kismat, Chanda and Thana',
    lead: 'The two card decks and the Thana jail can swing a game quickly.',
    rules: [
      'Draw a Kismat or Chanda card and do what it says: collect or pay cash, move forwards or backwards, repair properties, or go to Thana. Get Out of Thana Free cards stay with you until used.',
      'If you are only visiting Thana, nothing happens. If you are sent there, your turn ends immediately and you collect no GO salary.',
      'In Thana you still collect rent, trade, build and bid. To leave, roll doubles (that same roll moves you out, with no extra roll), play a Get Out of Thana Free card, or pay M50 before rolling. After three failed turns you must pay or use a card; if you cannot pay, the debt rules apply.',
    ],
  },
  {
    title: 'Trading',
    lead: 'Deals can exchange cash, unimproved properties and Get Out of Thana Free cards.',
    rules: [
      'Normally only the player whose turn it is can propose a trade. Trades are blocked while an auction or unpaid debt is pending.',
      'You cannot trade a property while any property in its colour set has buildings. The other player can accept, decline or counter; an open offer expires after 60 seconds or when the proposer’s turn ends.',
      'If you receive a mortgaged property, pay 10% interest immediately and keep it mortgaged, or pay the full unmortgage cost to clear it. Trades fail completely if either side cannot cover the cash.',
    ],
  },
  {
    title: 'Chaos and mutators',
    lead: 'Optional twists can change a single round or the entire game, and are chosen before the game starts.',
    rules: [
      'Chaos level Off, Mild, Medium or Wild controls how often events fire. Timed events last a set number of rounds (for example, Monsoon halves coastal rent and IPL Season boosts railway rent); instant events happen once (such as Diwali Bonus or Wealth Tax).',
      'Mutators last all game: Chai Tapri Jackpot collects taxes and fines in a pot, Random Starting Deals gives everyone two free streets, Rent Rush raises all rent, Hot Property boosts one deed each round, and Underdog Boost pays the lowest-net-worth players.',
      'Only one timed chaos event is active at a time, and chaos is capped so it never creates debt or bankrupts a player. Check the lobby and the in-game Chaos guide to see what is active.',
    ],
  },
  {
    title: 'House rules and timers',
    lead: 'The lobby can change several rules before the game starts, so check the table settings.',
    rules: [
      'Hosts can pick Classic or Quick, set the Quick round limit, relax full-set or even-building requirements, change the builds-per-turn cap and sell refund, allow trades outside your turn, and enable mutators.',
      'Online turn timers can be set to 30, 60, 90 or 120 seconds. When time runs out, the server makes one safe move: roll, pass on a buy, settle a debt or end the turn. It never buys, bids, builds or proposes trades for you.',
      'After two automatic turns in a row, a bot covers your seat until you take it back. Auctions keep their own timer.',
    ],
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
        Buy Indian cities, build havelis, dodge Income Tax and outlast the table. Here is how a game flows from the
        opening roll to the final rupee.
      </p>
      <ol className="mt-4 space-y-4">
        {SECTIONS.map((section, index) => (
          <li key={section.title} className="flex gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold/10 text-xs font-bold text-gold"
            >
              {index + 1}
            </span>
            <section className="min-w-0">
              <h3 className="text-sm font-bold text-ink">{section.title}</h3>
              <p className="mt-0.5 text-sm leading-6 text-ink/75">{section.lead}</p>
              <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink/75 marker:text-gold/70">
                {section.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </section>
          </li>
        ))}
      </ol>
      <p className="mt-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs leading-5 text-ink/70">
        House rules can relax full-set building, even building, the builds-per-turn cap, the sell refund or the
        trade-on-your-turn rule. Check the lobby before you start.
      </p>
    </Modal>
  );
}
