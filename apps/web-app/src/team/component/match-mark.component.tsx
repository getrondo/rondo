import { isDefined } from '@rnw-community/shared';

import styles from '../style/team-mark.module.css';

import { TeamDisc } from './team-disc.component.tsx';

import type { PairType } from '@rondo/board';
import type { BoardViewSchema } from '@rondo/contracts';
export const MatchMark = ({
    board,
    teams,
    score
}: {
    readonly board: typeof BoardViewSchema.Type;
    readonly teams: PairType;
    readonly score?: PairType | null | undefined;
}) => (
    <span className={styles.match}>
        <TeamDisc board={board} team={teams[0]} isAlone />
        <span className={styles.result}>{isDefined(score) ? `${score[0]}:${score[1]}` : '–'}</span>
        <TeamDisc board={board} team={teams[1]} isAlone />
    </span>
);
