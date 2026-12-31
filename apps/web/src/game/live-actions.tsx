import { isDefined } from '@rnw-community/shared';

import styles from './board.module.css';
import { MatchMark, TeamDisc } from './team-mark';

import type { BoardWords } from './board-text';
import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';
import type { FieldView } from '@rondo/core/board/phone';
import type { Pair } from '@rondo/core/record/interface/entry-body.interface';

type Done = (typeof PhoneSchema.Type)['done'][number];

interface LiveActionsProps {
    readonly board: typeof BoardViewSchema.Type;
    readonly view: FieldView;
    readonly last: Done | undefined;
    readonly nextPair: Pair | null;
    readonly isUrgent: boolean;
    readonly isChoosing: boolean;
    readonly canChange: boolean;
    readonly isRescue: boolean;
    readonly words: BoardWords;
    readonly onUndo: () => void;
    readonly onChange: () => void;
    readonly onGoOn: () => void;
}

export const LiveActions = (props: LiveActionsProps) => {
    const { board, view, last, nextPair, isUrgent, isChoosing, canChange, isRescue, words, onUndo, onChange, onGoOn } = props;
    // Two resting teams have their own row, which already names the next one
    const isAfterwardsKnown =
        view.isBegun &&
        view.resting.length < 2 &&
        isDefined(nextPair) &&
        board.teams.length > 2 &&
        !nextPair.some(team => view.busy.includes(team));
    const isIdle = !view.isBegun && !canChange;

    return (
        <div className={styles.actions} data-single={!isDefined(last) && !isRescue}>
            {isDefined(last) ? (
                <button type="button" className={styles.quiet} onClick={onUndo}>
                    <span>{words(last.kind === 'end' ? 'undoEnd' : 'undoGoal')}</span>
                    {last.kind === 'goal' ? <TeamDisc board={board} team={last.team} isAlone /> : null}
                    {last.kind === 'end' ? <MatchMark board={board} teams={last.teams} /> : null}
                </button>
            ) : null}
            {!isDefined(last) && isRescue ? (
                <button type="button" className={styles.quiet} disabled={isChoosing} onClick={onChange}>
                    {words('change')}
                </button>
            ) : null}
            <button
                type="button"
                className={styles.main}
                disabled={isChoosing || isIdle}
                data-idle={isIdle}
                data-urgent={isUrgent}
                onClick={onGoOn}
            >
                <span>{words(view.isBegun || !canChange ? 'finish' : 'change')}</span>
                {view.isBegun && view.next.kind === 'play_on' ? <small>{words('drawOn')}</small> : null}
                {isAfterwardsKnown ? (
                    <small>
                        {words('next')} <MatchMark board={board} teams={nextPair} />
                    </small>
                ) : null}
            </button>
        </div>
    );
};
