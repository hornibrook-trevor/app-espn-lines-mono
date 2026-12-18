export const TIEBREAKER_SEASON = 2026;
export const TIEBREAKER_SPORT = 'americanfootball_ncaaf';

// CFP schedule windows, expressed as midnight Central at each boundary.
export const TIEBREAKER_ROUNDS = [
  { number: 1, name: 'First Round', start: '2026-12-18T06:00:00.000Z', end: '2026-12-21T06:00:00.000Z' },
  { number: 2, name: 'Quarterfinals', start: '2026-12-30T06:00:00.000Z', end: '2027-01-02T06:00:00.000Z' },
  { number: 3, name: 'Semifinals', start: '2027-01-14T06:00:00.000Z', end: '2027-01-16T06:00:00.000Z' },
  { number: 4, name: 'Championship', start: '2027-01-25T06:00:00.000Z', end: '2027-01-26T06:00:00.000Z' },
];

const FIRST_ROUND_MATCHUPS = [
  ['Indiana Hoosiers', 'BYU Cougars'],
  ['Iowa Hawkeyes', 'Tennessee Volunteers'],
  ['Boise State Broncos', 'Texas Longhorns'],
  ['Texas Tech Red Raiders', 'Miami Hurricanes'],
];

const QUARTERFINAL_SEEDS = [
  'Utah Utes', 'Notre Dame Fighting Irish', 'Georgia Bulldogs', 'Wake Forest Demon Deacons',
];

export function isTiebreakerGame(round: number, teams: string[]): boolean {
  if (teams.length !== 2 || new Set(teams).size !== 2) return false;
  if (round === 1) {
    return FIRST_ROUND_MATCHUPS.some((matchup) => matchup.every((team) => teams.includes(team)));
  }
  if (round === 2) return teams.some((team) => QUARTERFINAL_SEEDS.includes(team));
  return round === 3 || round === 4;
}

export type TiebreakerStatus = 'won' | 'lost' | 'void' | 'pending';

export function advanceTiebreakerGroup(
  players: string[],
  outcomes: ReadonlyMap<string, TiebreakerStatus>,
): string[] | null {
  const scores = { won: 2, void: 1, lost: 0 };
  const ranked = players.flatMap((player) => {
    const outcome = outcomes.get(player);
    return outcome && outcome !== 'pending' ? [{ player, score: scores[outcome] }] : [];
  });
  if (ranked.length !== players.length) return null;

  const best = Math.max(...ranked.map(({ score }) => score));
  return ranked.filter(({ score }) => score === best).map(({ player }) => player);
}
