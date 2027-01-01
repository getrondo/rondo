import { isDefined } from '@rnw-community/shared';

import { pairKey } from './pair-key.util.ts';

import type { SolverInputInterface } from '../interface/solver-input.interface.ts';
import type { SolverModelInterface } from '../interface/solver-model.interface.ts';
import type { WeightsInterface } from '../interface/weights.interface.ts';
import type { PersonIdType } from '@rondo/contracts';

const anchorOf = (input: SolverInputInterface, ids: readonly PersonIdType[]): (number | null)[] => {
    const teamOf = new Map<PersonIdType, number>();

    for (const [team, members] of (input.anchor ?? []).entries()) {
        for (const member of members) {
            teamOf.set(member, team);
        }
    }

    return ids.map(id => teamOf.get(id) ?? null);
};

export const buildModel = (
    input: SolverInputInterface,
    weights: WeightsInterface,
    previous: readonly (readonly (readonly PersonIdType[])[])[]
): SolverModelInterface => {
    const players = input.players.toSorted((left, right) => left.id.localeCompare(right.id));
    const ids = players.map(player => player.id);
    const indexOf = new Map(ids.map((id, index) => [id, index]));
    const roleNames = [...new Set(players.flatMap(player => player.roles))].toSorted();
    const size = players.length;
    const pair = new Float64Array(size * size);
    const add = (first: number, second: number, value: number): void => {
        pair[first * size + second] = (pair[first * size + second] ?? 0) + value;
        pair[second * size + first] = (pair[second * size + first] ?? 0) + value;
    };

    for (const [first, left] of ids.entries()) {
        for (let second = first + 1; second < size; second += 1) {
            const right = ids[second];
            if (!isDefined(right)) {
                continue;
            }
            const key = pairKey(left, right);
            // A colour an admin fixed must outweigh the habit of playing together
            const isFixed = [left, right].some(id => input.homes?.get(id)?.isFixed === true);
            const habit = isFixed ? 0 : (input.habits.get(key) ?? 0);
            add(first, second, -weights.habit * habit + weights.variety * (input.recent.get(key) ?? 0));
        }
    }

    for (const [index, player] of players.entries()) {
        const host = isDefined(player.hostId) ? indexOf.get(player.hostId) : null;

        if (isDefined(host)) {
            add(index, host, -weights.host);
        }
    }

    for (const teams of previous) {
        for (const members of teams) {
            const indices = members.flatMap(member => indexOf.get(member) ?? []);

            for (const [position, first] of indices.entries()) {
                for (const second of indices.slice(position + 1)) {
                    add(first, second, weights.diversity);
                }
            }
        }
    }

    const teamCount = Math.max(1, input.teamCount);
    const anchor = anchorOf(input, ids);

    return {
        size,
        teamCount,
        ids,
        strength: players.map(player => player.strength),
        variance: players.map(player => player.uncertainty ** 2),
        shortScore: players.map(player => player.shortScore),
        isGk: players.map(player => player.isGk),
        roles: players.map(player => player.roles.map(role => roleNames.indexOf(role))),
        roleCount: roleNames.length,
        locked: players.map(player => {
            const team = input.locks.get(player.id);

            return isDefined(team) && team >= 0 && team < teamCount ? team : null;
        }),
        anchor,
        seat: Float64Array.from(
            ids.flatMap((id, player) => {
                const home = input.homes?.get(id);

                return Array.from(
                    { length: teamCount },
                    (_, team) =>
                        (isDefined(anchor[player]) && anchor[player] !== team ? weights.move : 0) +
                        (isDefined(home) && home.team !== team ? weights.home * (home.isFixed ? 4 : 1) : 0)
                );
            })
        ),
        pair,
        gkTotal: players.filter(player => player.isGk).length,
        meanStrength: size > 0 ? players.reduce((sum, player) => sum + player.strength, 0) / size : 0,
        weights
    };
};
