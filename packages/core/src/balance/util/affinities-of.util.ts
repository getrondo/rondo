import { isDefined } from '@rnw-community/shared';

import { countsOf } from './counts-of.util.ts';
import { newestFirst } from './newest-first.util.ts';

import type { AffinityInterface } from '../interface/affinity.interface.ts';
import type { ColouredRowInterface } from '../interface/coloured-row.interface.ts';
import type { PersonIdType, BadgeColourEnum } from '@rondo/contracts';

const recentSquads = 20;
const smoothing = 1;
const strongSquads = 8;
const strongShare = 0.8;
// One player fixed by an admin decides who wears which before the shares of a whole team do
const fixedShare = 20;

const affinityOf = (colours: readonly `${BadgeColourEnum}`[], fixed: `${BadgeColourEnum}` | null): AffinityInterface => {
    if (isDefined(fixed)) {
        return { shares: new Map([[fixed, fixedShare]]), home: fixed, fixed };
    }

    const counts = countsOf(colours);
    const [favourite, count] = counts[0] ?? [null, 0];

    return {
        shares: new Map(counts.map(([colour, games]) => [colour, games / (colours.length + smoothing)])),
        home: colours.length >= strongSquads && count / colours.length >= strongShare ? favourite : null,
        fixed
    };
};

export const affinitiesOf = (
    rows: readonly ColouredRowInterface[],
    players: ReadonlyMap<PersonIdType, `${BadgeColourEnum}` | null>
): Map<PersonIdType, AffinityInterface> => {
    const recent = newestFirst(rows);

    return new Map(
        [...players].map(([id, fixed]) => [
            id,
            affinityOf(
                recent.flatMap(row => (row.player === id && isDefined(row.colour) ? [row.colour] : [])).slice(0, recentSquads),
                fixed
            )
        ])
    );
};
