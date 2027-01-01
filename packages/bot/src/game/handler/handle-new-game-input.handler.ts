import { isNotEmptyString } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { GameCreationService } from '../service/game-creation.service.ts';
import { GameDraftService } from '../service/game-draft.service.ts';
import { applyText } from '../util/apply-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TypedInputInterface } from '../interface/typed-input.interface.ts';
import type { DraftSchema } from '@rondo/contracts';
import type { adminState } from '@rondo/db';

export const handleNewGameInput = Effect.fn('Bot.handleNewGameInput')(function* ({
    user,
    row,
    draft,
    input
}: {
    readonly user: MenuUserInterface;
    readonly row: typeof adminState.$inferSelect;
    readonly draft: typeof DraftSchema.cases.new.Type;
    readonly input: TypedInputInterface;
}) {
    const { loadNewGameData, applyPlaceInput } = yield* GameCreationService;
    const { clearOld, presentNewGame } = yield* GameDraftService;

    const dialogService = yield* DialogService;

    const data = yield* loadNewGameData(user);
    const placeInput = ['venue_name', 'map', 'address'].includes(draft.view);
    const outcome = placeInput ? null : applyText(draft, input.text ?? '', data);

    if ((outcome?._tag === 'pass' || !isNotEmptyString(input.text)) && !placeInput) {
        return false;
    }

    const taken = yield* dialogService.takeAwaiting(user.tgUserId, row.revision, user.now);

    if (Option.isNone(taken)) {
        return false;
    }

    yield* clearOld(user, row.messageId);

    if (placeInput) {
        const placed = yield* applyPlaceInput(user, draft, input);
        const fresh = yield* loadNewGameData(user);
        yield* presentNewGame({ user, draft: placed, data: fresh, at: { messageId: null, expected: taken.value.revision } });

        return true;
    }

    const next = outcome?._tag === 'draft' ? outcome.draft : { ...draft, notice: outcome?._tag === 'invalid' ? outcome.notice : null };
    yield* presentNewGame({ user, draft: next, data, at: { messageId: null, expected: taken.value.revision } });

    return true;
});
