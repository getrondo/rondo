import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { standingsOf, newestFirst, recordOf } from '@rondo/board';

import styles from '../../@generic/style/board.module.css';
import { MatchMark } from '../../team/component/match-mark.component.tsx';
import { TeamDisc } from '../../team/component/team-disc.component.tsx';
import { teamOf } from '../../team/util/team-of.util.ts';

import type { BoardWordsType } from '../../@generic/type/board-words.type.ts';
import type { BoardRequestSchema, BoardViewSchema } from '@rondo/contracts';

type PhoneEntry = (typeof BoardRequestSchema.Type)['entries'][number];

interface RecordTableProps {
    readonly board: typeof BoardViewSchema.Type;
    readonly pending: readonly PhoneEntry[];
    readonly words: BoardWordsType;
}

export const RecordTable = ({ board, pending, words }: RecordTableProps) => {
    const { matches } = recordOf(board, pending);
    const ended = matches.filter(({ isFinal }) => isFinal);

    if (!isNotEmptyArray(ended)) {
        return null;
    }

    const rows = standingsOf(
        board.teams.map(({ ordinal }) => ordinal),
        ended
    );

    const showGoals = rows[0]?.hasAllScores === true;

    return (
        <section className={styles.record}>
            <table>
                <thead>
                    <tr>
                        <th scope="col">{words('table')}</th>
                        <th scope="col">{words('played')}</th>
                        {showGoals ? <th scope="col">{words('balance')}</th> : null}
                        <th scope="col">{words('points')}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(({ team, played, scored, missed, points }) => (
                        <tr key={team}>
                            <th scope="row">
                                <TeamDisc board={board} team={team} /> {teamOf(board, team).name}
                            </th>
                            <td>{played}</td>
                            {showGoals ? <td>{played > 0 ? `${scored}:${missed}` : '–'}</td> : null}
                            <td>
                                <b>{points}</b>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <h2>{words('matches')}</h2>
            <ol>
                {newestFirst(ended).map(({ id, teams, score, winner }) => (
                    <li key={id}>
                        {isDefined(score) ? (
                            <MatchMark board={board} teams={teams} score={score} />
                        ) : (
                            <span>
                                <TeamDisc board={board} team={winner === teams[1] ? teams[1] : teams[0]} isAlone />{' '}
                                {words(winner === 0 ? 'draw' : 'won')}{' '}
                                <TeamDisc board={board} team={winner === teams[1] ? teams[0] : teams[1]} isAlone />
                            </span>
                        )}
                    </li>
                ))}
            </ol>
        </section>
    );
};
