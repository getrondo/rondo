import { isDefined } from '@rnw-community/shared';

import { teamName } from './team-name.util.ts';

import type { TeamPlacementInterface } from '../../lineup/interface/team-placement.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

// «Name → 🔴 Червоні» per move, «+ Name → 🔴 Червоні» for a newcomer, «− Name» for who left
export const lineupDiff = (
    before: readonly TeamPlacementInterface[],
    after: readonly TeamPlacementInterface[],
    locale: `${LocaleEnum}`
): string[] => {
    const placed = new Map(before.map(entry => [entry.personId, entry]));
    const kept = new Set(after.map(entry => entry.personId));
    const moved = after.flatMap(entry => {
        const previous = placed.get(entry.personId);

        const team = `${entry.badge} ${teamName(locale, entry.badge, entry.team)}`;

        if (!isDefined(previous)) {
            return [`+ ${entry.name} → ${team}`];
        }

        return previous.badge === entry.badge ? [] : [`${entry.name} → ${team}`];
    });

    return [...moved, ...before.filter(entry => !kept.has(entry.personId)).map(entry => `− ${entry.name}`)];
};
