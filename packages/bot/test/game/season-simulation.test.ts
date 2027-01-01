import { describe, it, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { addDays } from '@rondo/core';

import { toShortId } from '../../src/@generic/util/to-short-id.util.ts';
import { newGameKeyboard } from '../../src/game/screen/new-game-keyboard.screen.ts';
import { applyOp } from '../../src/game/util/apply-op.util.ts';
import { applyText } from '../../src/game/util/apply-text.util.ts';
import { startDraft } from '../../src/game/util/start-draft.util.ts';
import { withVenue } from '../../src/game/util/with-venue.util.ts';
import { syntheticSeason } from '../@generic/util/synthetic-season.util.ts';

import type { NewGameDataInterface } from '../../src/game/interface/new-game-data.interface.ts';
import type { VenueChoiceInterface } from '../../src/game/interface/venue-choice.interface.ts';
import type { SeasonGameInterface } from '../@generic/interface/season-game.interface.ts';
import type { DraftSchema } from '@rondo/contracts';

interface Effort {
    readonly taps: number;
    readonly typed: number;
    readonly changed: number;
}

const venueIds: Readonly<Record<string, string>> = {
    arena: '019ab2c3-0000-7000-8000-000000000001',
    park: '019ab2c3-0000-7000-8000-000000000002',
    lake: '019ab2c3-0000-7000-8000-000000000003',
    hill: '019ab2c3-0000-7000-8000-000000000004'
};

const named = (id: string): VenueChoiceInterface => ({ id, name: `${id.slice(0, 8)} Field`, label: id.slice(0, 8), located: true });

const buttonsOf = (draft: typeof DraftSchema.cases.new.Type, data: NewGameDataInterface) =>
    newGameKeyboard({ draft, data, locale: 'uk', revision: 0 })
        .flat()
        .map(button => {
            const [, , op = '', arg = ''] = button.callback_data.split(':');

            return { op, arg };
        });

const has = ({
    draft,
    data,
    op,
    arg
}: {
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly data: NewGameDataInterface;
    readonly op: string;
    readonly arg: string;
}) => buttonsOf(draft, data).some(button => button.op === op && button.arg === arg);

const compact = (value: string) => value.replaceAll('-', '');

const planGame = (target: SeasonGameInterface, data: NewGameDataInterface): Effort => {
    let draft = startDraft(data);
    let taps = 1;
    let typed = 0;
    const tap = (op: string, arg = '') => {
        draft = applyOp(draft, { op, arg }, data);
        taps += 1;
    };
    const type = (text: string) => {
        const outcome = applyText(draft, text, data);
        draft = outcome._tag === 'draft' ? outcome.draft : draft;
        taps += 1;
        typed += text.length;
    };
    const differs = () => [
        draft.localDate !== target.localDate,
        draft.venueId !== target.venueId,
        draft.localTime !== target.localTime,
        draft.places !== target.capacityMax
    ];
    const changed = differs().filter(Boolean).length;
    const alternative = buttonsOf(draft, data).find(button => button.op === 'a');

    if (isDefined(alternative) && alternative.arg === compact(target.localDate)) {
        const swapped = applyOp(draft, { op: 'a', arg: alternative.arg }, data);

        if (swapped.venueId === target.venueId && swapped.localTime === target.localTime) {
            tap('a', alternative.arg);
        }
    }

    if (draft.localDate !== target.localDate) {
        tap('d');

        if (has({ draft, data, op: 'ds', arg: compact(target.localDate) })) {
            tap('ds', compact(target.localDate));
        } else {
            type(`${Number(target.localDate.slice(8))}.${Number(target.localDate.slice(5, 7))}`);
        }
    }

    if (draft.venueId !== target.venueId) {
        const venueId = target.venueId ?? '';
        tap('v');

        if (has({ draft, data, op: 'vs', arg: toShortId(venueId) })) {
            tap('vs', toShortId(venueId));
        } else if (data.venues.some(venue => venue.id === venueId)) {
            tap('vl', '0');
            tap('vs', toShortId(venueId));
        } else {
            tap('vn');
            draft = withVenue({ draft, venueId, data: { ...data, venues: [...data.venues, named(venueId)] }, view: 'map' });
            taps += 1;
            typed += named(venueId).name.length;

            if (draft.view === 'map') {
                tap('ms');
            }
        }
    }

    if (draft.localTime !== target.localTime) {
        tap('t');

        if (has({ draft, data, op: 'ts', arg: target.localTime.replace(':', '') })) {
            tap('ts', target.localTime.replace(':', ''));
        } else {
            type(target.localTime.replace(':', ''));
        }
    }

    const gap = (target.capacityMax ?? 0) - (draft.places ?? 0);

    if (gap !== 0 && Math.abs(gap) <= 2) {
        Array.from({ length: Math.abs(gap) }, () => tap(gap > 0 ? 'p+' : 'p-'));
    } else if (gap !== 0) {
        tap('pz');
        type(String(target.capacityMax));
    }

    tap('ok');

    return { taps, typed, changed };
};

const simulate = () => {
    const season = syntheticSeason();

    return season.map((game, index) => {
        const today = addDays(game.localDate, -1);
        const history = season.slice(0, index).filter(earlier => earlier.localDate < today);
        const used = new Set(history.map(earlier => earlier.venueId ?? ''));
        const data: NewGameDataInterface = {
            history,
            planned: [],
            venues: [venueIds.arena ?? '', venueIds.park ?? '', venueIds.lake ?? '', ...used]
                .filter((id, position, all) => all.indexOf(id) === position)
                .map(id => named(id)),
            today,
            nowTime: '12:00',
            hasGroup: true,
            chats: [{ id: '-1', title: 'Main', topicId: null, weekdays: [] }],
            selfChatId: '1',
            lastChatId: null,
            typingHint: false
        };

        return { game, effort: planGame(game, data), warm: history.length >= 4 };
    });
};

describe('a synthetic season through the /newgame screens', () => {
    const results = simulate().filter(result => result.warm);

    it('posts a usual game in two taps', () => {
        const usual = results.filter(result => result.effort.changed === 0);

        expect(usual.map(result => [result.effort.taps, result.effort.typed])).toEqual(Array.from({ length: usual.length }, () => [2, 0]));
        expect(usual.length).toBeGreaterThan(results.length * 0.7);
    });

    it('needs at most four taps for one changed value and six for a new place', () => {
        const oneChange = results.filter(result => result.effort.changed === 1).filter(result => result.game.kind !== 'new-place');
        const newPlace = results.filter(result => result.game.kind === 'new-place');

        expect(oneChange.filter(result => result.effort.taps > 4).map(result => result.game)).toEqual([]);
        expect(newPlace.map(result => result.effort)).toEqual([{ taps: 6, typed: 14, changed: 1 }]);
    });

    it('reports the effort per kind of game', () => {
        const summary = Object.fromEntries(
            ['usual', 'one-off', 'new-place'].map(kind => {
                const games = results.filter(result => result.game.kind === kind);
                const taps = games.map(result => result.effort.taps);

                const byTaps = Object.fromEntries(
                    [...new Set(taps)]
                        .toSorted((left, right) => left - right)
                        .map(count => [count, taps.filter(value => value === count).length])
                );

                return [kind, { games: games.length, byTaps, typed: games.reduce((sum, result) => sum + result.effort.typed, 0) }];
            })
        );

        expect(summary).toMatchInlineSnapshot(`
          {
            "new-place": {
              "byTaps": {
                "6": 1,
              },
              "games": 1,
              "typed": 14,
            },
            "one-off": {
              "byTaps": {
                "10": 1,
                "8": 4,
              },
              "games": 5,
              "typed": 0,
            },
            "usual": {
              "byTaps": {
                "2": 61,
                "3": 9,
                "4": 11,
              },
              "games": 81,
              "typed": 0,
            },
          }
        `);
    });
});
