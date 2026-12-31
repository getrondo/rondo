import { isDefined } from '@rnw-community/shared';

import { badgeOfColour } from '../@generic/util/badge-of-colour.util.ts';
import { formatSessionLabel } from '../@generic/util/format-session-label.util.ts';
import { paddedColours } from '../@generic/util/padded-colours.util.ts';

import type { TeamPlacementInterface } from '../lineup/interface/team-placement.interface.ts';
import type { SessionViewInterface } from '../session/interface/session-view.interface.ts';
import type { LineupPost, PostTeam } from './interface/lineup-post.interface';
import type { TeamMember } from './interface/team-inputs.interface';
import type { DraftStateSchema, LocaleEnum } from '@rondo/contracts';

export const postTeamsOf = (state: typeof DraftStateSchema.Type, members: readonly TeamMember[]): PostTeam[] => {
    const colours = paddedColours(state.colours, state.teams.length);

    return state.teams.map((personIds, index) => ({
        colour: colours[index] ?? '',
        badge: badgeOfColour(colours[index])?.badge ?? `${index + 1}.`,
        members: personIds.flatMap(personId => {
            const member = members.find(entry => entry.personId === personId);

            return isDefined(member)
                ? [
                      {
                          personId,
                          name: member.displayName,
                          tgUserId: member.tgUserId,
                          username: member.username,
                          isGk: state.keepers.includes(personId),
                          isGuest: member.isGuest,
                          hostId: member.hostId
                      }
                  ]
                : [];
        })
    }));
};

export const postOf = (
    game: SessionViewInterface,
    teams: readonly PostTeam[],
    options: { readonly locale: `${LocaleEnum}`; readonly showHandles: boolean; readonly isUpdate: boolean }
): LineupPost => ({ title: formatSessionLabel(options.locale, game), teams, ...options });

export const placementOf = (teams: readonly PostTeam[]): TeamPlacementInterface[] =>
    teams.flatMap((entry, index) =>
        entry.members.map(member => ({ personId: member.personId, name: member.name, badge: entry.badge, team: index + 1 }))
    );
