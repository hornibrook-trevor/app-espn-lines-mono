import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { OddsModule } from '../odds/odds.module';
import { OddsLatest, OddsLatestSchema } from '../odds/odds.schema';
import { GameResult, GameResultSchema } from '../results/game-result.schema';
import { ResultsModule } from '../results/results.module';
import { User, UserSchema } from '../users/users.schema';
import { TiebreakerPick, TiebreakerPickSchema } from './tiebreaker-pick.schema';
import { TiebreakersController } from './tiebreakers.controller';

@Module({
  imports: [
    OddsModule,
    ResultsModule,
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: GameResult.name, schema: GameResultSchema },
      { name: OddsLatest.name, schema: OddsLatestSchema },
      { name: TiebreakerPick.name, schema: TiebreakerPickSchema },
    ]),
  ],
  controllers: [TiebreakersController],
})
export class TiebreakersModule {}
