import { requiredId } from '@rondo/contracts/testing';
import { DbService, teamColor, team, teamMember } from '@rondo/db';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { testClock } from '../constant/test-clock.constant.ts';

import { teamsGame } from './teams-game.util.ts';

const colours = [
    { name: 'red', emoji: '🔴' },
    { name: 'blue', emoji: '🔵' },
    { name: 'green', emoji: '🟢' },
    { name: 'yellow', emoji: '🟡' },
    { name: 'white', emoji: '⚪' },
    { name: 'orange', emoji: '🟠' }
];

// A game that has started with its teams posted: four players each, the first of every team in goal
export const matchNight = Effect.fn('test.matchNight')(function* (
    slug: string,
    options: { readonly adminId: number; readonly groupChatId: number | null; readonly teams: number }
) {
    const db = yield* DbService;
    const game = yield* teamsGame(slug, { ...options, players: options.teams * 4 + 1 });

    for (const [index, colour] of colours.slice(0, options.teams).entries()) {
        const [stored] = yield* db
            .insert(teamColor)
            .values({ communityId: game.communityId, ...colour })
            .onConflictDoUpdate({ target: [teamColor.communityId, teamColor.name], set: colour })
            .returning({ id: teamColor.id });
        const publishedAt = yield* DateTime.nowAsDate;
        const [created] = yield* db
            .insert(team)
            .values({ sessionId: game.sessionId, ordinal: index + 1, colorId: stored?.id ?? null, publishedAt })
            .returning({ id: team.id });
        yield* db.insert(teamMember).values(
            game.people.slice(index * 4, index * 4 + 4).map((personId, position) => ({
                teamId: requiredId(created?.id),
                sessionId: game.sessionId,
                personId,
                isGk: position === 0
            }))
        );
    }

    yield* testClock.setNow(testClock.kickOff);

    return game;
});
