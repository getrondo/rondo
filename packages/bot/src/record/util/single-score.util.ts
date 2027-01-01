import { isDefined } from '@rnw-community/shared';

import type { GameRecordInterface } from '@rondo/board';

export const singleScore = ({ matches }: GameRecordInterface) => {
    const [match] = matches;
    if (matches.length !== 1 || !isDefined(match?.score)) {
        return null;
    }
    const { score, teams } = match;
    const first = score[1] > score[0] ? 1 : 0;
    const second = first === 0 ? 1 : 0;

    return { left: teams[first], right: teams[second], score: `${score[first]}:${score[second]}`, draw: score[0] === score[1] };
};
