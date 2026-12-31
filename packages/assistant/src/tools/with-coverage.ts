import { coverageText, type DateRangeInterface, StatisticService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import type { LocaleEnum } from '@rondo/contracts';

export const withCoverage = <Value, Failure, Requirements>(
    scope: { readonly communityId: string; readonly locale: `${LocaleEnum}` },
    query: Effect.Effect<Value, Failure, Requirements>,
    range?: DateRangeInterface
) =>
    Effect.all({
        result: query,
        coverage: Effect.gen(function* () {
            const statisticService = yield* StatisticService;
            return yield* statisticService.coverage(scope.communityId, range);
        })
    }).pipe(Effect.map(({ result, coverage }) => ({ result, coverage, coverageText: coverageText(scope.locale, coverage) })));
