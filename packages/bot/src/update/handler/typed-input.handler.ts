import { isDefined, isBoolean } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { handleGameInput } from '../../game/handler/handle-game-input.handler.ts';
import { handleNewGameInput } from '../../game/handler/handle-new-game-input.handler.ts';
import { decodeNewDraft } from '../../game/util/decode-new-draft.util.ts';
import { TeamEntryService } from '../../team/service/team-entry.service.ts';
import { TeamViewService } from '../../team/service/team-view.service.ts';
import { decodeTeamsDraft } from '../../team/util/decode-teams-draft.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MessageType } from '@rondo/telegram';

export const typedInput = Effect.fn('Bot.typedInput')(function* (user: MenuUserInterface, message: MessageType) {
    const dialogService = yield* DialogService;
    const { handleTeamsInput } = yield* TeamEntryService;
    const { showEditor } = yield* TeamViewService;

    const state = yield* dialogService.loadInput(user, message.message_id);
    if (Option.isNone(state)) {
        return false;
    }

    if (!isDefined(state.value.awaiting)) {
        const used = decodeTeamsDraft(state.value.draft);
        if (Option.isNone(used)) {
            return false;
        }

        yield* showEditor({ user, sessionId: used.value.sessionId, messageId: null, notes: [] });

        return true;
    }

    const draft = decodeNewDraft(state.value.draft);
    if (Option.isNone(draft)) {
        const textInput = message.text?.trim() ?? '';
        const result = yield* handleGameInput(user, state.value, textInput);
        return isBoolean(result) ? result : yield* handleTeamsInput(user, { ...result, inputMessageId: message.message_id }, textInput);
    }

    const location = isDefined(message.location) ? { lat: message.location.latitude, lng: message.location.longitude } : null;

    return yield* handleNewGameInput({
        user,
        row: state.value,
        draft: draft.value,
        input: { text: message.text?.trim() ?? null, location }
    });
});
