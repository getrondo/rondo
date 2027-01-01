import { isDefined } from '@rnw-community/shared';
import { DraftSchema, type ActionSchema } from '@rondo/contracts';
import { type SessionViewInterface, SessionService } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { GameActionService } from '../service/game-action.service.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameEditService } from '../service/game-edit.service.ts';
import { decodeGameDraft } from '../util/decode-game-draft.util.ts';
import { parseDate } from '../util/parse-date.util.ts';
import { parseTime } from '../util/parse-time.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MenuKeyType } from '../../@generic/type/menu-key.type.ts';
import type { NewGameDataInterface } from '../interface/new-game-data.interface.ts';
import type { adminState } from '@rondo/db';

const decodeTeams = Schema.decodeUnknownOption(DraftSchema.cases.teams);

type Typed =
    | { readonly _tag: 'change'; readonly change: Partial<typeof ActionSchema.cases.update_session.Type> }
    | { readonly _tag: 'notice'; readonly notice: MenuKeyType }
    | null;

const isPast = (data: NewGameDataInterface, localDate: string, localTime: string): boolean =>
    localDate === data.today && localTime <= data.nowTime;

const typedDay = (game: SessionViewInterface, text: string, data: NewGameDataInterface): Typed => {
    const parsed = parseDate(text, data.today);
    const notices: Readonly<Record<string, MenuKeyType>> = { past: 'pastDate', bad: 'badDate' };

    if (parsed._tag !== 'date') {
        const notice = notices[parsed._tag];

        return isDefined(notice) ? { _tag: 'notice', notice } : null;
    }

    return isPast(data, parsed.value, game.localTime)
        ? { _tag: 'notice', notice: 'pastTime' }
        : { _tag: 'change', change: { localDate: parsed.value } };
};

const typedTime = (game: SessionViewInterface, text: string, data: NewGameDataInterface): Typed => {
    const parsed = parseTime(text);

    if (parsed._tag === 'other') {
        return null;
    }

    if (parsed._tag === 'bad') {
        return { _tag: 'notice', notice: 'badTime' };
    }

    return isPast(data, game.localDate, parsed.value)
        ? { _tag: 'notice', notice: 'pastTime' }
        : { _tag: 'change', change: { localTime: parsed.value } };
};

const typedSize = (text: string): Typed => {
    if (!/^\d+$/u.test(text)) {
        return null;
    }

    const places = Number(text);

    return places >= 1 && places <= 99 ? { _tag: 'change', change: { capacityMax: places } } : { _tag: 'notice', notice: 'badPlaces' };
};

const typedOf = ({
    draft,
    game,
    text,
    data
}: {
    readonly draft: typeof DraftSchema.cases.game.Type;
    readonly game: SessionViewInterface;
    readonly text: string;
    readonly data: NewGameDataInterface;
}): Typed => {
    switch (draft.view) {
        case 'day': {
            return typedDay(game, text, data);
        }
        case 'time': {
            return typedTime(game, text, data);
        }
        case 'size': {
            return typedSize(text);
        }
        case 'place':
        case 'venue_name':
        case 'venues':
        case 'cancel':
        case 'confirm': {
            return null;
        }
        default: {
            return draft.view satisfies never;
        }
    }
};

export const handleGameInput = Effect.fn('Bot.handleGameInput')(function* (
    user: MenuUserInterface,
    row: typeof adminState.$inferSelect,
    text: string
) {
    const { changeCapacity } = yield* GameActionService;
    const { loadNewGameData } = yield* GameCreationService;
    const { showGameList, showConfirm, typedPlace } = yield* GameEditService;
    const dialogService = yield* DialogService;
    const sessionService = yield* SessionService;

    const teams = decodeTeams(row.draft);
    if (Option.isSome(teams)) {
        return { draft: teams.value, revision: row.revision };
    }

    const draft = decodeGameDraft(row.draft);

    if (Option.isNone(draft) || draft.value.view === 'confirm') {
        return false;
    }

    const game = yield* sessionService.findInCommunity(user.communityId, draft.value.sessionId);

    if (Option.isNone(game)) {
        return false;
    }

    const data = yield* loadNewGameData(user);
    const typed =
        draft.value.view === 'place' || draft.value.view === 'venue_name'
            ? yield* typedPlace(user, text, draft.value.view === 'venue_name')
            : typedOf({ draft: draft.value, game: game.value, text, data });

    if (!isDefined(typed)) {
        return false;
    }

    const taken = yield* dialogService.takeAwaiting(user.tgUserId, row.revision, user.now);

    if (Option.isNone(taken)) {
        return false;
    }

    if (typed._tag === 'notice') {
        yield* showGameList({
            user,
            game: game.value,
            data,
            list: {
                view: draft.value.view,
                page: draft.value.page,
                notice: typed.notice,
                at: { messageId: null, expected: taken.value.revision }
            }
        });

        return true;
    }

    const proposed: typeof ActionSchema.cases.update_session.Type = {
        _tag: 'update_session',
        sessionId: game.value.id,
        notify: true,
        ...typed.change
    };
    if (
        isDefined(row.messageId) &&
        isDefined(proposed.capacityMax) &&
        isDefined(game.value.capacityMax) &&
        proposed.capacityMax > game.value.capacityMax
    ) {
        yield* changeCapacity(user, proposed, row.messageId);
        return true;
    }
    yield* showConfirm({
        user,
        proposed,
        at: { messageId: null, expected: taken.value.revision }
    });

    return true;
});
