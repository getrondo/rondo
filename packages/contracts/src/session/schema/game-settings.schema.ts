import * as Schema from 'effect/Schema';

import { DrawRuleEnum } from '../enum/draw-rule.enum.ts';
import { WinRuleEnum } from '../enum/win-rule.enum.ts';

const minutes = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 600 }));
const goals = Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })));

export const GameSettingsSchema = Schema.Struct({
    duration: Schema.Int.check(Schema.isBetween({ minimum: 20, maximum: 600 })),
    minutes,
    goalLimit: goals,
    drawRule: Schema.Enum(DrawRuleEnum),
    winRule: Schema.Enum(WinRuleEnum),
    twoMinutes: Schema.optional(Schema.NullOr(minutes)),
    twoGoalLimit: Schema.optional(goals)
});
