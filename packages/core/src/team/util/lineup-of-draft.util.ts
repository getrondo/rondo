import { isNotEmptyArray, isDefined } from '@rnw-community/shared';

import { badgeOfColour } from '../../@generic/util/badge-of-colour.util.ts';
import { formatSessionLabel } from '../../@generic/util/format-session-label.util.ts';
import { paddedColours } from '../../@generic/util/padded-colours.util.ts';
import { text } from '../../@generic/util/text.util.ts';

import { lineupDiff } from './lineup-diff.util.ts';
import { lineupPostHtml } from './lineup-post-html.util.ts';

import type { TeamPlacementInterface } from '../../lineup/interface/team-placement.interface.ts';
import type { PostTeamInterface } from '../interface/post-team.interface.ts';
import type { TeamInputsInterface } from '../interface/team-inputs.interface.ts';
import type { TeamMemberInterface } from '../interface/team-member.interface.ts';
import type { DraftStateSchema, LocaleEnum } from '@rondo/contracts';

const postTeamsOf = (state: typeof DraftStateSchema.Type, members: readonly TeamMemberInterface[]): PostTeamInterface[] => {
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

export const lineupOfDraft = (
    inputs: TeamInputsInterface,
    state: typeof DraftStateSchema.Type,
    {
        previous,
        locale,
        diffLocale
    }: { readonly previous: readonly TeamPlacementInterface[]; readonly locale: LocaleEnum; readonly diffLocale: LocaleEnum }
) => {
    const teams = postTeamsOf(state, inputs.members);

    const placement = teams.flatMap((entry, index) =>
        entry.members.map(member => ({ personId: member.personId, name: member.name, badge: entry.badge, team: index + 1 }))
    );
    const diff = isNotEmptyArray(previous) ? lineupDiff(previous, placement, diffLocale) : [];
    const teamOf = new Map(previous.map(entry => [entry.personId, entry.team]));
    const isSquadChanged = previous.length !== placement.length || placement.some(entry => teamOf.get(entry.personId) !== entry.team);
    const post = (isUpdate: boolean) =>
        lineupPostHtml({
            title: formatSessionLabel(locale, inputs.game),
            teams,
            locale,
            showHandles: inputs.settings.showHandles,
            isUpdate
        });

    return { teams, diff, isSquadChanged, post, boardLabel: text(locale, 'board') };
};
