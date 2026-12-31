import { isDefined } from '@rnw-community/shared';
import { badges, type TierType, playersOf, TeamPreferenceService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { editorScreen } from './teams-editor.screen';
import { settingsScreen } from './teams-screens';
import { actorOf, loadView } from './teams-view';

import type { MenuUser } from '../screen.interface';
import type { TeamsTap } from './teams-callback';
import type { EditorView } from './teams-view.interface';

const nextTier: Readonly<Record<TierType | 'none', TierType>> = { none: 'normal', normal: 'strong', strong: 'new', new: 'normal' };

export const tierTap = Effect.fn('Bot.teamsTier')(function* (user: MenuUser, view: EditorView, tap: TeamsTap) {
    const teamPreferenceService = yield* TeamPreferenceService;

    const personId = playersOf(view.row.state)[Number(tap.args[0])];
    const member = view.inputs.members.find(entry => entry.personId === personId);

    if (isDefined(member) && !member.isGuest) {
        yield* teamPreferenceService.setSeedRating({
            communityId: user.communityId,
            personId: member.personId,
            tier: nextTier[member.tier ?? 'none'],
            actorPersonId: yield* actorOf(user)
        });
    }

    const fresh = yield* loadView(user, tap.sessionId, { page: tap.page });

    return settingsScreen(user, fresh);
});

export const homeColourTap = Effect.fn('Bot.teamsHomeColour')(function* (user: MenuUser, view: EditorView, tap: TeamsTap) {
    const teamPreferenceService = yield* TeamPreferenceService;

    const personId = playersOf(view.row.state)[Number(tap.args[0])] ?? null;

    if (isDefined(personId) && view.inputs.affinities.has(personId)) {
        yield* teamPreferenceService.setHomeColour({
            communityId: user.communityId,
            personId,
            colour: badges[Number(tap.args[1])]?.colour ?? null,
            actorPersonId: yield* actorOf(user)
        });
    }

    const fresh = yield* loadView(user, tap.sessionId, { page: tap.page });

    return editorScreen(user, { ...fresh, selected: personId });
});
