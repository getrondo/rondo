import styles from '../style/team-mark.module.css';
import { teamOf } from '../util/team-of.util.ts';

import type { PairType } from '@rondo/board';
import type { BoardViewSchema } from '@rondo/contracts';
export const PairBib = ({ board, teams }: { readonly board: typeof BoardViewSchema.Type; readonly teams: PairType }) => (
    <span className={styles.bib}>
        {teams.map(team => (
            <span key={team} style={teamOf(board, team).look}>
                {teamOf(board, team).name}
            </span>
        ))}
    </span>
);
