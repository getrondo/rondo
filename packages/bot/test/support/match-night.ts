import { team, teamColor, teamMember } from '@rondo/db/schema/play.schema';
import { Db } from '@rondo/db/service/db.service';
import * as Effect from 'effect/Effect';

import { setNow } from './fixed-clock';
import { teamsGame } from './teams-game';

export const kickOff = Date.parse('2026-11-27T18:05:00Z');

const colours = [
    { name: 'red', emoji: '🔴' },
    { name: 'blue', emoji: '🔵' },
    { name: 'green', emoji: '🟢' }
];

// A game that has started with its teams posted: four players each, the first of every team in goal
export const matchNight = Effect.fn('test.matchNight')(function* (
    slug: string,
    options: { readonly adminId: number; readonly groupChatId: number | null; readonly teams: number }
) {
    const db = yield* Db;
    const game = yield* teamsGame(slug, { ...options, players: options.teams * 4 + 1 });

    for (const [index, colour] of colours.slice(0, options.teams).entries()) {
        const [stored] = yield* db
            .insert(teamColor)
            .values({ communityId: game.communityId, ...colour })
            .onConflictDoUpdate({ target: [teamColor.communityId, teamColor.name], set: colour })
            .returning({ id: teamColor.id });
        const [created] = yield* db
            .insert(team)
            .values({ sessionId: game.sessionId, ordinal: index + 1, colorId: stored?.id ?? null, publishedAt: new Date() })
            .returning({ id: team.id });
        yield* db.insert(teamMember).values(
            game.people.slice(index * 4, index * 4 + 4).map((personId, position) => ({
                teamId: created?.id ?? '',
                sessionId: game.sessionId,
                personId,
                isGk: position === 0
            }))
        );
    }

    yield* setNow(kickOff);

    return game;
});
