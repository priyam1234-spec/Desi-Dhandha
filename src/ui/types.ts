import type { BotLevel } from '../engine/bots/chooseAction.ts';
import type { HouseRules } from '../engine/types.ts';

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
  houseRules?: Partial<HouseRules>;
}
