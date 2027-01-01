import type { PairType } from '@rondo/board';
import type { BoardViewSchema } from '@rondo/contracts';
// Teams of the other pitch cannot play here at the same time
export const freePairs = ({ teams }: typeof BoardViewSchema.Type, busy: readonly number[]): PairType[] => {
    const free = teams.map(({ ordinal }) => ordinal).filter(ordinal => !busy.includes(ordinal));

    return free.flatMap((ordinal, index) => free.slice(index + 1).map((other): PairType => [ordinal, other]));
};
