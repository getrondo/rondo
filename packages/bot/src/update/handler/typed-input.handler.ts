import { isDefined, isBoolean } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { handleGameInput } from '../../game/handler/handle-game-input.handler.ts';
import { handleNewGameInput } from '../../game/handler/handle-new-game-input.handler.ts';
import { decodeNewDraft } from '../../game/util/decode-new-draft.util.ts';
import { TeamEntryService } from '../../team/service/team-entry.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MessageType } from '@rondo/telegram';

export const typedInput = Effect.fn('Bot.typedInput')(function* (user: MenuUserInterface, message: MessageType, updateId: number) {
    const dialogService = yield* DialogService;
    const { handleTeamsInput } = yield* TeamEntryService;

    const state = yield* dialogService.load(user.tgUserId, user.now);
    if (Option.isNone(state) || !isDefined(state.value.awaiting)) {
        return false;
    }

    const draft = decodeNewDraft(state.value.draft);
    if (Option.isNone(draft)) {
        const textInput = message.text?.trim() ?? '';
        const result = yield* handleGameInput(user, state.value, textInput);
        return isBoolean(result) ? result : yield* handleTeamsInput(user, { ...result, updateId }, textInput);
    }

    const location = isDefined(message.location) ? { lat: message.location.latitude, lng: message.location.longitude } : null;

    return yield* handleNewGameInput({
        user,
        row: state.value,
        draft: draft.value,
        input: { text: message.text?.trim() ?? null, location }
    });
});
