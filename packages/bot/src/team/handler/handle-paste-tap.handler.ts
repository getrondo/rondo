import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type PasteSchema, AwaitingEnum } from '@rondo/contracts';
import { TeamDraftService, choose } from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { TeamEntryService } from '../service/team-entry.service.ts';
import { TeamViewService } from '../service/team-view.service.ts';
import { decodePaste } from '../util/decode-paste.util.ts';
import { decodeTeamsDraft } from '../util/decode-teams-draft.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';

const decodeAwaiting = Schema.decodeUnknownOption(Schema.Enum(AwaitingEnum));

export const handlePasteTap = Effect.fn('Bot.handlePasteTap')(function* (
    user: MenuUserInterface,
    tap: TeamsTapInterface,
    messageId: number
) {
    const { showPasted, placePaste } = yield* TeamEntryService;
    const { showEditor } = yield* TeamViewService;
    const db = yield* DbService;
    const teamDraftService = yield* TeamDraftService;
    const dialogService = yield* DialogService;
    const state = yield* dialogService.load(user.tgUserId, user.now);
    const draft = state.pipe(Option.flatMap(row => decodeTeamsDraft(row.draft)));
    const paste = draft.pipe(Option.flatMap(value => decodePaste(value.paste)));

    if (Option.isNone(state) || Option.isNone(paste) || Option.isNone(draft)) {
        yield* showEditor({ user, sessionId: tap.sessionId, messageId, notes: [] });

        return Option.none<string>();
    }

    const [revision, first, second] = tap.args;
    const index = Number(first);
    const member = paste.value.teams.flatMap(team => team.members)[index];

    if (
        draft.value.sessionId !== tap.sessionId ||
        revision !== String(paste.value.revision) ||
        (tap.op === 'Q' && !isNotEmptyArray(member?.candidates)) ||
        !(yield* dialogService.matchesMessage(user, state.value, { messageId, isCurrent: true }))
    ) {
        return Option.some(menuText(user.locale, 'stale'));
    }

    const answered = tap.op === 'U' ? paste.value : choose(paste.value, index, member?.candidates[Number(second)]?.personId ?? null);
    // The answer is taken, and the paste cleared or its next question stored, in one transaction: a retried tap finds nothing to answer
    const awaiting = Option.getOrNull(decodeAwaiting(state.value.awaiting));
    const withPaste = (next: typeof PasteSchema.Type | null) => ({
        ...state.value,
        messageId,
        awaiting,
        draft: { ...draft.value, paste: next },
        now: user.now
    });

    const outcome = yield* db.transaction(() =>
        Effect.gen(function* () {
            const claimed = yield* dialogService.write(withPaste(null), state.value.revision);

            if (Option.isNone(claimed)) {
                return null;
            }

            // A paste answered over teams changed meanwhile applies nothing: the list is pasted again
            if ((yield* teamDraftService.lockedVersion(tap.sessionId)) !== tap.version) {
                return { _tag: 'stale' as const };
            }

            const placed = yield* placePaste({
                user,
                sessionId: tap.sessionId,
                paste: answered,
                addUnknown: tap.op === 'U' ? first === '1' : null
            });

            if (placed._tag === 'question') {
                yield* dialogService.write(withPaste(placed.paste), claimed.value.revision);
            }

            return placed;
        })
    );

    if (outcome?._tag === 'stale') {
        yield* showEditor({ user, sessionId: tap.sessionId, messageId, notes: [teamsText(user.locale, 'pasteStale')] });
    } else if (isDefined(outcome)) {
        yield* showPasted({ user, sessionId: tap.sessionId, messageId, outcome });
    }
    return Option.none<string>();
});
