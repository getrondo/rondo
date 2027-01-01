import { isDefined } from '@rnw-community/shared';

import styles from '../../@generic/style/board.module.css';
import { TeamDisc } from '../../team/component/team-disc.component.tsx';
import { teamOf } from '../../team/util/team-of.util.ts';

import type { BoardWordsType } from '../../@generic/type/board-words.type.ts';
import type { PairType, FieldViewInterface } from '@rondo/board';
import type { BoardViewSchema } from '@rondo/contracts';

interface RestingProps {
    readonly board: typeof BoardViewSchema.Type;
    readonly view: FieldViewInterface;
    readonly nextPair: PairType | null;
    readonly words: BoardWordsType;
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
