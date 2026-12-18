export interface IPickSummary {
  _id: string;
  userId?: { displayName?: string };
  eventId?: string;
  team: string;
  market?: 'spreads' | 'totals';
  line: number;
  season: number;
  week: number;
  sportKey?: string;
  awayTeam?: string | null;
  homeTeam?: string | null;
  status: string;
  margin?: number | null;
  supercharged?: boolean;
  createdAt: Date;
}

export interface TiebreakerSummaryPlayer {
  userId: string;
  name: string;
  place: number;
  team: string | null;
  market: 'spreads' | 'totals' | null;
  line: number | null;
  status: 'pending' | 'won' | 'lost' | 'void' | 'not-submitted';
  margin: number | null;
  awayTeam: string | null;
  homeTeam: string | null;
}

export interface TiebreakerRoundSummary {
  number: number;
  name: string;
  players: TiebreakerSummaryPlayer[];
}

export interface TiebreakerSummary {
  season: number;
  rounds: TiebreakerRoundSummary[];
}
