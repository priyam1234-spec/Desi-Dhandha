import type { BotLevel } from '../engine/bots/chooseAction.ts';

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
    requireFullSetForBuilding: boolean;
    maxBuildsPerTurn: number | null;
    evenBuilding: boolean;
    sellRefundPct: number;
    freeParkingJackpot: boolean;
    tradingAnytime: boolean;
    startingCash: number;
  };
}
