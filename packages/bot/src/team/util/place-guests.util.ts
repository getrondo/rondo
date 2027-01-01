import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { SignupStatusEnum, type DraftStateSchema, type PersonIdType } from '@rondo/contracts';
import { movePlayers, teamIndexOf, withChange } from '@rondo/core';

type State = typeof DraftStateSchema.Type;

export const placeGuests = (
    before: State,
    state: State,
    {
        added,
        host
    }: {
        readonly added: readonly { readonly personId: PersonIdType; readonly version: string; readonly status: SignupStatusEnum }[];
        readonly host: PersonIdType | null;
    }
): State => {
    const seated = added.filter(entry => entry.status === SignupStatusEnum.IN).map(entry => entry.personId);
    const sizes = state.teams.map(team => team.length);
    const hostTeam = isDefined(host) ? teamIndexOf(state, host) : -1;
    const placed = isNotEmptyArray(seated)
        ? movePlayers(state, seated, hostTeam >= 0 ? hostTeam : sizes.indexOf(Math.min(...sizes)))
        : state;
    const [guest] = added;
    if (!isDefined(guest) || added.length !== 1) {
        return { ...placed, history: [] };
    }
    // Even a queued guest needs a snapshot from before the signup
    const roster = { _tag: 'guest', personId: guest.personId, version: guest.version } as const;
    return { ...placed, history: withChange(before, { roster }).history };
};
