import { isDefined } from '@rnw-community/shared';
import {
    TelegramAccountService,
    SignupService,
    SeatService,
    playersOf,
    TeamDraftService,
    TeamPreferenceService,
    badges,
    type TierType
} from '@rondo/core';
import * as Effect from 'effect/Effect';

import { colourScreen } from '../screen/colour.screen.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { joinersScreen } from '../screen/joiners.screen.ts';
import { namePrompt } from '../screen/name-prompt.screen.ts';
import { playerColourScreen } from '../screen/player-colour.screen.ts';
import { removeScreen } from '../screen/remove.screen.ts';
import { settingsScreen } from '../screen/settings.screen.ts';
import { TeamPublishService } from '../service/team-publish.service.ts';
import { TeamViewService } from '../service/team-view.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const nextTier: Readonly<Record<TierType | 'none', TierType>> = { none: 'strong', normal: 'strong', strong: 'new', new: 'normal' };

const tierTap = Effect.fn('Bot.tierTap')(function* (user: MenuUserInterface, view: EditorViewInterface, tap: TeamsTapInterface) {
    const teamPreferenceService = yield* TeamPreferenceService;
    const telegramAccountService = yield* TelegramAccountService;
    const { loadView } = yield* TeamViewService;
    const personId = playersOf(view.row.state)[Number(tap.args[0])];
    const member = view.inputs.members.find(entry => entry.personId === personId);

    const drafts = yield* TeamDraftService;
    if (tap.version !== view.row.version || !isDefined(member) || member.isGuest) {
        return settingsScreen(user, view);
    }

    const actorPersonId = yield* telegramAccountService.personIdOf(user.tgUserId);
    // Claim this version before advancing the cycle, even if two callbacks race
    yield* drafts.change(
        { sessionId: tap.sessionId, version: tap.version, key: `${user.tgUserId}:Y:${tap.args[0]}`, actorPersonId },
        state =>
            teamPreferenceService
                .setSeedRating({
                    communityId: user.communityId,
                    personId: member.personId,
                    tier: nextTier[member.tier ?? 'none'],
                    actorPersonId
                })
                .pipe(Effect.as({ ...state }))
    );

    const fresh = yield* loadView(user, tap.sessionId, { page: tap.page });

    return settingsScreen(user, fresh);
});

const homeColourTap = Effect.fn('Bot.homeColourTap')(function* (
    user: MenuUserInterface,
    view: EditorViewInterface,
    tap: TeamsTapInterface
) {
    const teamPreferenceService = yield* TeamPreferenceService;
    const telegramAccountService = yield* TelegramAccountService;
    const { loadView } = yield* TeamViewService;
    const personId = playersOf(view.row.state)[Number(tap.args[0])] ?? null;

    if (isDefined(personId) && view.inputs.affinities.has(personId)) {
        yield* teamPreferenceService.setHomeColour({
            communityId: user.communityId,
            personId,
            colour: badges[Number(tap.args[1])]?.colour ?? null,
            actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
        });
    }

    const fresh = yield* loadView(user, tap.sessionId, { page: tap.page });

    return editorScreen(user, { ...fresh, selected: personId });
});

const viewScreen = Effect.fn('Bot.viewScreen')(function* (user: MenuUserInterface, view: EditorViewInterface, tap: TeamsTapInterface) {
    const seatService = yield* SeatService;
    const signupService = yield* SignupService;
    const { loadOverview } = yield* TeamPublishService;
    const selected = playersOf(view.row.state)[Number(tap.args[0])] ?? null;

    switch (tap.op) {
        case 's': {
            return editorScreen(user, { ...view, selected });
        }
        case 'c': {
            return colourScreen(user, view, Math.min(Number(tap.args[0]), view.row.state.teams.length - 1));
        }
        case 'z': {
            return playerColourScreen(user, view, selected);
        }
        case 'g': {
            return namePrompt(user, view, selected);
        }
        case 'L': {
            return settingsScreen(user, view);
        }
        case 'j': {
            const candidates = yield* seatService.joinCandidates(user.communityId, view.row.sessionId, 12);

            return joinersScreen(user, view, candidates);
        }
        case 'r': {
            if (!isDefined(selected)) {
                return editorScreen(user, view);
            }
            if (isDefined(view.noShows)) {
                return editorScreen(user, { ...view, selected });
            }
            const taken = yield* seatService.taken(view.row.sessionId);
            const limit = view.inputs.game.capacityMax;
            const isKeeper = view.inputs.members.some(member => member.personId === selected && member.isGk);
            // The first in the queue is named only when this removal really frees a field seat
            const isFreed = isDefined(limit) && !isKeeper && taken - 1 < limit;

            return removeScreen(user, view, {
                personId: selected,
                guests: (yield* signupService.guestsOf(view.row.sessionId, selected)).length,
                waiting: isFreed ? (view.waiting[0] ?? null) : null,
                hasStarted: user.now.getTime() >= view.inputs.game.startsAt.getTime()
            });
        }
        case 'RB':
        case 'O': {
            return yield* loadOverview(user, view);
        }
        default: {
            return editorScreen(user, view);
        }
    }
});

export const tapScreen = (user: MenuUserInterface, view: EditorViewInterface, tap: TeamsTapInterface) => {
    if (tap.op === 'Y') {
        return tierTap(user, view, tap);
    }

    return tap.op === 'Z' ? homeColourTap(user, view, tap) : viewScreen(user, view, tap);
};
