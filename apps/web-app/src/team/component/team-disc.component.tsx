import styles from '../style/team-mark.module.css';
import { teamOf } from '../util/team-of.util.ts';

import type { BoardViewSchema } from '@rondo/contracts';

interface TeamDiscProps {
    readonly board: typeof BoardViewSchema.Type;
    readonly team: number;
    // No team name stands next to it
    readonly isAlone?: boolean;
}

export const TeamDisc = ({ board, team, isAlone = false }: TeamDiscProps) => {
    const { look, name } = teamOf(board, team);

    return (
        <span
            className={styles.disc}
            style={{ background: look.background }}
            {...(isAlone ? { role: 'img', 'aria-label': name } : { 'aria-hidden': true })}
        />
    );
};
