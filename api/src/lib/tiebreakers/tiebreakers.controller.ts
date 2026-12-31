import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Logger,
  OnModuleInit,
  Post,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsIn, IsNumber, IsString, Length } from 'class-validator';
import type { Request } from 'express';
import { Model, Types } from 'mongoose';
import { JwtAuthGuard } from '../auth/jwt/jwt-auth.guard';
import { OddsLatest } from '../odds/odds.schema';
import { OddsService } from '../odds/odds.service';
import { GameResult } from '../results/game-result.schema';
import { ResultsService } from '../results/results.service';
import { User } from '../users/users.schema';
import { resolveUserSports } from '../utils/sports';
import { TiebreakerPick } from './tiebreaker-pick.schema';
import {
  advanceTiebreakerGroup,
  isTiebreakerGame,
  TIEBREAKER_ROUNDS,
  TIEBREAKER_SEASON,
  TIEBREAKER_SPORT,
  type TiebreakerStatus,
} from './tiebreaker-rounds';

class SubmitTiebreakerPick {
  @IsString()
  @Length(1, 120)
  eventId: string;

  @IsString()
  @Length(1, 120)
  team: string;

  @IsIn(['spreads', 'totals'])
  market: 'spreads' | 'totals';

  @IsNumber()
  line: number;
}

@Controller('tiebreakers')
@UseGuards(JwtAuthGuard)
export class TiebreakersController implements OnModuleInit {
  private readonly log = new Logger(TiebreakersController.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(TiebreakerPick.name) private readonly picks: Model<TiebreakerPick>,
    @InjectModel(OddsLatest.name) private readonly odds: Model<OddsLatest>,
    @InjectModel(GameResult.name) private readonly games: Model<GameResult>,
    private readonly oddsService: OddsService,
    private readonly results: ResultsService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recordSeathQuarterfinalPick();
  }

  private async recordSeathQuarterfinalPick(): Promise<void> {
    const seathId = '6a95bf02d6e5e4c39dd37fa6';
    const daleId = '6a7cc88b24a1d98663c0ca39';
    const user = await this.users.findOne({
      _id: new Types.ObjectId(seathId), displayName: 'Seath',
      tiebreakerSeason: TIEBREAKER_SEASON, tiebreakerPlace: 1,
      approved: true, active: { $ne: false },
    }).select('_id').lean();
    if (!user) throw new Error('Seath correction: expected player and tie group not found');

    const filter = { userId: new Types.ObjectId(seathId), season: TIEBREAKER_SEASON, round: 2 };
    const matches = (pick: TiebreakerPick | null): boolean =>
      !!pick && pick.place === 1 && pick.team === 'Notre Dame Fighting Irish' &&
      pick.market === 'spreads' && pick.line === -8.5;
    const existing = await this.picks.findOne(filter).lean();
    if (existing) {
      if (!matches(existing)) throw new Error('Seath correction: conflicting Quarterfinal pick exists');
      this.log.log('Seath correction: Notre Dame -8.5 already stored');
      return;
    }

    const firstRound = await this.picks.find({
      season: TIEBREAKER_SEASON, place: 1, round: 1,
    }).lean();
    const graded = await this.gradeHistory(firstRound);
    if (graded.length !== 2 ||
        graded.find((pick) => String(pick.userId) === seathId)?.status !== 'lost' ||
        graded.find((pick) => String(pick.userId) === daleId)?.status !== 'lost') {
      throw new Error('Seath correction: first-place First Round tie is not two losses');
    }

    const round = TIEBREAKER_ROUNDS[1];
    const now = new Date();
    const findEventIds = async (): Promise<string[]> => {
      const quotes = await this.odds.find({
        sport: TIEBREAKER_SPORT, bookmakerKey: 'draftkings', market: 'spreads',
        team: 'Notre Dame Fighting Irish',
        commenceTime: { $gte: round.start, $lt: round.end, $gt: now.toISOString() },
      }).select('eventId').lean();
      return [...new Set(quotes.map((quote) => quote.eventId))];
    };
    let eventIds = await findEventIds();
    if (eventIds.length === 0) {
      await this.oddsService.fetchAndSaveSportMainlines(TIEBREAKER_SPORT, {
        allowInsert: true, markets: 'spreads', bookmakers: 'draftkings',
      });
      eventIds = await findEventIds();
    }
    if (eventIds.length !== 1) throw new Error('Seath correction: Notre Dame event is missing or ambiguous');
    const eventId = eventIds[0];
    const teams = await this.odds.distinct('team', {
      eventId, sport: TIEBREAKER_SPORT, bookmakerKey: 'draftkings', market: 'spreads',
    });
    if (teams.length !== 2 || !teams.includes('Notre Dame Fighting Irish') ||
        !teams.includes('Iowa Hawkeyes') || !isTiebreakerGame(2, teams)) {
      throw new Error('Seath correction: Notre Dame/Iowa event did not match');
    }

    try {
      await this.picks.create({
        ...filter, place: 1, eventId, team: 'Notre Dame Fighting Irish',
        market: 'spreads', line: -8.5,
        commissionerNote: 'Historical line requested after the pending prior-round result blocked submission',
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    const stored = await this.picks.findOne(filter).lean();
    if (!matches(stored) || stored?.eventId !== eventId) {
      throw new Error('Seath correction: saved Quarterfinal pick did not match');
    }
    this.log.log('Seath correction: Notre Dame -8.5 saved and read back');
  }

  @Get()
  async view(@Req() request: Request) {
    const userId = this.userId(request);
    const now = new Date();
    const entry = await this.entry(userId, now);
    if (!entry) return { eligible: false };
    const { activeRound, canPick, history, place, message } = entry;
    const selections = activeRound && canPick
      ? await this.odds.find({
          sport: TIEBREAKER_SPORT,
          bookmakerKey: 'draftkings',
          market: { $in: ['spreads', 'totals'] },
          commenceTime: { $gte: activeRound.start, $lt: activeRound.end, $gt: now.toISOString() },
          line: { $type: 'number' },
        }).sort({ commenceTime: 1, eventId: 1, market: 1, selection: 1 }).lean()
      : [];
    const matches = new Map<string, string[]>();
    for (const row of selections) {
      if (row.market === 'spreads' && row.team) {
        const teams = matches.get(row.eventId) ?? [];
        if (!teams.includes(row.team)) teams.push(row.team);
        matches.set(row.eventId, teams);
      }
    }
    const available = activeRound
      ? selections.filter((row) => isTiebreakerGame(activeRound.number, matches.get(row.eventId) ?? []))
      : [];
    return {
      eligible: true,
      season: TIEBREAKER_SEASON,
      place,
      round: activeRound?.name ?? null,
      message: canPick && !available.length ? 'No open playoff lines are available for this round.' : message,
      history: history.filter((pick) => String(pick.userId) === userId).map((pick) => ({
        round: TIEBREAKER_ROUNDS.find((round) => round.number === pick.round)?.name,
        team: pick.team,
        line: pick.line,
        market: pick.market,
        status: pick.status,
      })),
      options: available.flatMap((row) => row.team && row.line != null ? [{
        id: String(row._id),
        eventId: row.eventId,
        team: row.team,
        market: row.market,
        line: row.line,
        matchup: matches.get(row.eventId)?.join(' vs. ') ?? row.team,
      }] : []),
    };
  }

  @Get('summary')
  async summary() {
    const [enrolled, picks] = await Promise.all([
      this.users.find({
        tiebreakerSeason: TIEBREAKER_SEASON,
        tiebreakerPlace: { $gt: 0 }, approved: true, active: { $ne: false },
      }).select('displayName tiebreakerPlace sports').lean(),
      this.picks.find({ season: TIEBREAKER_SEASON }).lean(),
    ]);
    const eventIds = [...new Set(picks.map((pick) => pick.eventId))];
    const [history, participants, gameOdds] = await Promise.all([
      this.gradeHistory(picks),
      this.users.find({ _id: { $in: picks.map((pick) => pick.userId) } }).select('displayName').lean(),
      this.odds.find({ eventId: { $in: eventIds }, market: 'spreads' })
        .select('eventId team selection').lean(),
    ]);

    const names = new Map([...enrolled, ...participants].map((user) => [
      String(user._id), user.displayName,
    ]));
    const matchups = new Map<string, { awayTeam?: string; homeTeam?: string }>();
    for (const row of gameOdds) {
      if (row.selection !== 'away' && row.selection !== 'home') continue;
      const matchup = matchups.get(row.eventId) ?? {};
      if (row.selection === 'away') matchup.awayTeam = row.team;
      else matchup.homeTeam = row.team;
      matchups.set(row.eventId, matchup);
    }
    const groups = new Map<number, string[]>();
    for (const user of enrolled) {
      if (!user.tiebreakerPlace || !resolveUserSports(user.sports).includes(TIEBREAKER_SPORT)) continue;
      const members = groups.get(user.tiebreakerPlace) ?? [];
      members.push(String(user._id));
      groups.set(user.tiebreakerPlace, members);
    }

    const rounds = TIEBREAKER_ROUNDS.map(({ number, name, end }) => {
      const roundPicks = history.filter((pick) => pick.round === number);
      const entries = new Map(roundPicks.map((pick) => [String(pick.userId), pick.place]));
      const byUser = new Map(roundPicks.map((pick) => [String(pick.userId), pick]));
      const outcomes = new Map(roundPicks.map((pick) => [String(pick.userId), pick.status]));
      for (const [place, members] of groups) {
        for (const member of members) {
          if (!entries.has(member)) entries.set(member, place);
        }
        const advancing = Date.now() >= Date.parse(end) && members.length > 1
          ? advanceTiebreakerGroup(members, outcomes) : null;
        if (advancing && advancing.length > 1) groups.set(place, advancing);
        else groups.delete(place);
      }
      const players = [...entries].map(([userId, place]) => {
        const pick = byUser.get(userId);
        const matchup = pick ? matchups.get(pick.eventId) : undefined;
        return {
          userId,
          name: names.get(userId) ?? 'Former player',
          place,
          team: pick?.team ?? null,
          market: pick?.market ?? null,
          line: pick?.line ?? null,
          status: pick?.status ?? 'not-submitted',
          margin: pick?.margin ?? null,
          awayTeam: matchup?.awayTeam ?? null,
          homeTeam: matchup?.homeTeam ?? null,
        };
      }).sort((a, b) => a.place - b.place || a.name.localeCompare(b.name));
      return { number, name, players };
    });
    return { season: TIEBREAKER_SEASON, rounds };
  }

  @Post()
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  async submit(@Req() request: Request, @Body() dto: SubmitTiebreakerPick) {
    const userId = this.userId(request);
    const now = new Date();
    const state = await this.entry(userId, now);
    const round = state?.activeRound;
    if (!state || !round || !state.canPick) {
      throw new ForbiddenException('You cannot submit a pick for this playoff round.');
    }
    const selection = await this.odds.findOne({
      eventId: dto.eventId,
      team: dto.team,
      market: dto.market,
      sport: TIEBREAKER_SPORT,
      bookmakerKey: 'draftkings',
    }).lean();
    const kickoff = selection ? Date.parse(selection.commenceTime) : NaN;
    if (!Number.isFinite(kickoff) || kickoff < Date.parse(round.start) ||
        kickoff >= Date.parse(round.end) || kickoff <= now.getTime()) {
      throw new BadRequestException('Select a game in this round that has not started.');
    }
    const teams = await this.odds.distinct('team', {
      eventId: dto.eventId, sport: TIEBREAKER_SPORT, bookmakerKey: 'draftkings', market: 'spreads',
      team: { $type: 'string' },
    });
    if (!isTiebreakerGame(round.number, teams)) {
      throw new BadRequestException('This matchup is outside the College Football Playoff round.');
    }
    const quote = await this.oddsService.getDraftKingsLine(dto.eventId, dto.team, dto.market);
    if (!quote || !Number.isFinite(quote.line)) {
      throw new BadRequestException('The current line is unavailable.');
    }
    if (quote.line !== dto.line) {
      throw new ConflictException('The line changed. Refresh the round and review the new line.');
    }
    const latest = await this.entry(userId, new Date());
    const latestKickoff = await this.oddsService.getEventCommenceTime(dto.eventId);
    const kickoffTime = latestKickoff ? Date.parse(latestKickoff) : NaN;
    if (!latest?.canPick || latest.place !== state.place ||
        latest.activeRound?.number !== round.number || !Number.isFinite(kickoffTime) ||
        kickoffTime <= Date.now() || kickoffTime < Date.parse(round.start) ||
        kickoffTime >= Date.parse(round.end)) {
      throw new ForbiddenException('This pick is no longer available.');
    }
    try {
      await this.picks.create({
        userId: new Types.ObjectId(userId),
        season: TIEBREAKER_SEASON,
        round: round.number,
        place: state.place,
        eventId: dto.eventId,
        team: dto.team,
        market: dto.market,
        line: quote.line,
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new ConflictException('You already submitted a pick in this round.');
      }
      throw error;
    }
    return { saved: true };
  }

  private async gradeHistory<T extends TiebreakerPick>(picks: T[]) {
    const finals = await this.games.find({
      eventId: { $in: picks.map((pick) => pick.eventId) }, completed: true, sportKey: TIEBREAKER_SPORT,
    }).lean();
    const byEvent = new Map(finals.map((game) => [game.eventId, game]));
    return picks.map((pick) => {
      const game = byEvent.get(pick.eventId);
      const outcome = game && (pick.market === 'totals'
        ? this.results.gradeTotals(pick.team, pick.line, game.homeScore, game.awayScore)
        : this.results.gradeAts(pick.team, pick.line, game.homeTeam, game.awayTeam, game.homeScore, game.awayScore));
      const status: TiebreakerStatus = outcome ? outcome.status : 'pending';
      return { ...pick, status, margin: outcome?.margin ?? null };
    });
  }

  private userId(request: Request): string {
    const user = request.user as { userId?: string; sub?: string } | undefined;
    const id = user?.userId || user?.sub;
    if (!id || !Types.ObjectId.isValid(id)) throw new ForbiddenException();
    return id;
  }

  private async entry(userId: string, now: Date) {
    const user = await this.users.findById(userId)
      .select('tiebreakerSeason tiebreakerPlace active approved sports').lean();
    if (!user?.approved || user.active === false || user.tiebreakerSeason !== TIEBREAKER_SEASON ||
        !user.tiebreakerPlace || !resolveUserSports(user.sports).includes(TIEBREAKER_SPORT)) return null;
    const place = user.tiebreakerPlace;
    const [roster, picks] = await Promise.all([
      this.users.find({
        tiebreakerSeason: TIEBREAKER_SEASON, tiebreakerPlace: place, approved: true, active: { $ne: false },
      }).select('_id sports').lean(),
      this.picks.find({ season: TIEBREAKER_SEASON, place }).sort({ round: 1 }).lean(),
    ]);
    const history = await this.gradeHistory(picks);
    let players = roster.filter((player) => resolveUserSports(player.sports).includes(TIEBREAKER_SPORT))
      .map((player) => String(player._id));
    const state = {
      place, history, activeRound: TIEBREAKER_ROUNDS.find((round) => now.getTime() < Date.parse(round.end)),
      canPick: false, message: '',
    };
    if (players.length < 2) return { ...state, message: 'The commissioner must confirm the tie group.' };

    for (const round of TIEBREAKER_ROUNDS) {
      if (round.number === state.activeRound?.number) {
        if (now.getTime() < Date.parse(TIEBREAKER_ROUNDS[0].start)) {
          return { ...state, message: 'The tiebreaker is scheduled to open on December 18.' };
        }
        if (history.some((pick) => pick.round === round.number && String(pick.userId) === userId)) {
          return { ...state, message: 'Your pick is locked for this round.' };
        }
        return { ...state, canPick: players.includes(userId), message: 'Select one pick for this round.' };
      }
      const outcomes = new Map(history.filter((pick) => pick.round === round.number)
        .map((pick) => [String(pick.userId), pick.status]));
      const advanced = advanceTiebreakerGroup(players, outcomes);
      if (!advanced) return { ...state, message: 'Waiting on a prior round or a commissioner decision.' };
      if (advanced.length === 1) return { ...state, message: 'This tie group is resolved.' };
      if (!advanced.includes(userId)) return { ...state, message: 'Your tiebreaker run is complete.' };
      players = advanced;
    }
    return { ...state, message: 'The group is still tied. The commissioner will resolve it.' };
  }
}
