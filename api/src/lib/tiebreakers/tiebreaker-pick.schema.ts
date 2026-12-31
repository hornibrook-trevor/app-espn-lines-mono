import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

@Schema({ timestamps: true })
export class TiebreakerPick {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  season: number;

  @Prop({ required: true })
  round: number;

  @Prop({ required: true })
  place: number;

  @Prop({ required: true })
  eventId: string;

  @Prop({ required: true })
  team: string;

  @Prop({ required: true, enum: ['spreads', 'totals'] })
  market: 'spreads' | 'totals';

  @Prop({ type: Number, required: true })
  line: number;

  @Prop()
  commissionerNote?: string;
}

export const TiebreakerPickSchema = SchemaFactory.createForClass(TiebreakerPick);
TiebreakerPickSchema.index({ userId: 1, season: 1, round: 1 }, { unique: true });
TiebreakerPickSchema.index({ season: 1, place: 1, round: 1 });
