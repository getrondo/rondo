import { DbService, signup } from '@rondo/db';
import * as Effect from 'effect/Effect';

import { TelegramAccountService } from '../../../src/person/service/telegram-account.service.ts';
import { seedGame } from '../../../src/testing.ts';

export const playedGame = Effect.fn('test.playedGame')(function* (slug: string, count: number, base: number) {
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;
    const { communityId, sessionId } = yield* seedGame(slug);
    const people: string[] = [];

    for (let index = 0; index < count; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            communityId,
            { id: BigInt(base + index), firstName: `Draft${index}` },
            'active'
        );
        yield* db.insert(signup).values({ sessionId, personId, status: 'in', role: index < 2 ? 'gk' : 'field' });
        people.push(personId);
    }

    return { communityId, sessionId, people };
});
