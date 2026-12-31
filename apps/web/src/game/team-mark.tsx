import { isDefined } from '@rnw-community/shared';

import { teamOf } from './team-look';
import styles from './team-mark.module.css';

import type { PairType } from '@rondo/board';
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

export const MatchMark = ({
    board,
    teams,
    score
}: {
    readonly board: typeof BoardViewSchema.Type;
    readonly teams: PairType;
    readonly score?: PairType;
}) => (
    <span className={styles.match}>
        <TeamDisc board={board} team={teams[0]} isAlone />
        <span className={styles.result}>{isDefined(score) ? `${score[0]}:${score[1]}` : '–'}</span>
        <TeamDisc board={board} team={teams[1]} isAlone />
    </span>
);

export const PairBib = ({ board, teams }: { readonly board: typeof BoardViewSchema.Type; readonly teams: PairType }) => (
    <span className={styles.bib}>
        {teams.map(team => (
            <span key={team} style={teamOf(board, team).look}>
                {teamOf(board, team).name}
            </span>
        ))}
    </span>
);
