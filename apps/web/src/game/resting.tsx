import { isDefined } from '@rnw-community/shared';

import styles from './board.module.css';
import { teamOf } from './team-look';
import { TeamDisc } from './team-mark';

import type { BoardWords } from './board-text';
import type { BoardViewSchema } from '@rondo/contracts';
import type { FieldView } from '@rondo/core/board/phone';
import type { Pair } from '@rondo/core/record/interface/entry-body.interface';

interface RestingProps {
    readonly board: typeof BoardViewSchema.Type;
    readonly view: FieldView;
    readonly nextPair: Pair | null;
    readonly words: BoardWords;
    readonly onIncoming: (team: number) => void;
}

export const Resting = ({ board, view, nextPair, words, onIncoming }: RestingProps) => {
    const { resting } = view;

    // With one team resting, the main button already names it
    if (resting.length < 2) {
        return null;
    }

    return (
        <div className={styles.resting}>
            <span>{words('resting')}</span>
            {resting.map(team => (
                <button
                    key={team}
                    type="button"
                    disabled={!isDefined(nextPair)}
                    aria-pressed={nextPair?.includes(team) ?? false}
                    onClick={() => onIncoming(team)}
                >
                    <TeamDisc board={board} team={team} />
                    <span>{teamOf(board, team).name}</span>
                </button>
            ))}
        </div>
    );
};
