import type { BotLevel } from '../engine/bots/chooseAction.ts';
import type { GameMode, RoundLimit } from '../engine/gameModes.ts';

export interface Seat {
  id: string;
  name: string;
  tokenId: string;
  color: string;
  isBot: boolean;
  level: BotLevel;
}

export interface LocalConfig {
  seats: Seat[];
  houseRules?: {
    gameMode: GameMode;
    roundLimit: RoundLimit | null;
    requireFullSetForBuilding: boolean;
    maxBuildsPerTurn: number | null;
    evenBuilding: boolean;
    sellRefundPct: number;
    freeParkingJackpot: boolean;
    tradingAnytime: boolean;
  };
}
