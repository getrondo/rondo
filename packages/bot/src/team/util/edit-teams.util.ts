import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    type TeamInputsInterface,
    movePlayers,
    teamIndexOf,
    syncByAdmin,
    playersOf,
    rebalanced,
    swapPlayers,
    toggleLock,
    toggleKeeper,
    shuffled,
    nextVariant,
    freshState,
    badges,
    setColour
} from '@rondo/core';

import { hostGuestsInTeam } from './host-guests-in-team.util.ts';

import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';
import type { PersonIdType, DraftStateSchema } from '@rondo/contracts';

const swapOrPlace = (state: typeof DraftStateSchema.Type, first: PersonIdType, second: PersonIdType): typeof DraftStateSchema.Type => {
    if (state.pending.includes(first) && state.pending.includes(second)) {
        return state;
    }

    if (state.pending.includes(first)) {
        return movePlayers(state, [first], teamIndexOf(state, second));
    }

    return state.pending.includes(second) ? movePlayers(state, [second], teamIndexOf(state, first)) : swapPlayers(state, first, second);
};

export const editTeams = (state: typeof DraftStateSchema.Type, inputs: TeamInputsInterface, tap: TeamsTapInterface) => {
    const players = playersOf(state);
    const at = (position: number) => players[Number(tap.args[position])];
    const first = at(0);
    const second = at(1);
    const number = (position: number) => Number(tap.args[position]);
    const roster = inputs.members.map(member => member.personId);

    switch (tap.op) {
        case 'w': {
            return isDefined(first) && isDefined(second) ? swapOrPlace(state, first, second) : state;
        }
        case 'm': {
            if (!isDefined(first)) {
                return state;
            }
            const guests = tap.args[2] === '1' ? hostGuestsInTeam(state, inputs, first) : [];

            return movePlayers(state, [first, ...guests], number(1));
        }
        case 'l': {
            return isDefined(first) ? toggleLock(state, first) : state;
        }
        case 'k': {
            return isDefined(first) ? toggleKeeper(state, first) : state;
        }
        case 'h': {
            return shuffled(inputs, state);
        }
        case 'V': {
            const next = syncByAdmin(nextVariant(inputs, state), roster);

            return isNotEmptyArray(next.pending) ? rebalanced(inputs, next) : next;
        }
        case 'b':
        case 'A': {
            return rebalanced(inputs, state);
        }
        case 'f': {
            return freshState(inputs, state.teams.length, state);
        }
        case 'n': {
            return freshState(inputs, Math.max(2, Math.min(6, number(0))), state);
        }
        case 'C': {
            const badge = badges[number(1)];

            return isDefined(badge) ? setColour(state, number(0), badge.colour) : state;
        }
        default: {
            return null;
        }
    }
};
