import { isDefined } from '@rnw-community/shared';

import boardStyles from '../../@generic/style/board.module.css';
import { clockText } from '../../@generic/util/clock-text.util.ts';
import { teamOf } from '../../team/util/team-of.util.ts';
import styles from '../style/pitch.module.css';

import type { BoardWordsType } from '../../@generic/type/board-words.type.ts';
import type { FieldViewInterface } from '@rondo/board';
import type { BoardViewSchema } from '@rondo/contracts';
import type { ReactNode } from 'react';

type BoardKey = Parameters<BoardWordsType>[0];

interface PitchProps {
    readonly board: typeof BoardViewSchema.Type;
    readonly view: FieldViewInterface;
    readonly clock: { readonly isRunning: boolean; readonly leftMs: number; readonly isOver: boolean };
    readonly words: BoardWordsType;
    // Whoever recorded one goal knows how
    readonly isKnown: boolean;
    readonly onGoal: (side: 0 | 1) => void;
    readonly onClock: () => void;
    readonly children: ReactNode;
}

const clockKey = (isRunning: boolean, hasRun: boolean): BoardKey => {
    if (isRunning) {
        return 'pause';
    }

    return hasRun ? 'resume' : 'start';
};

const clockState = ({ isRunning, isOver }: PitchProps['clock']): string => {
    if (isOver) {
        return 'over';
    }

    return isRunning ? 'running' : 'waiting';
};

const scorersOf = (match: FieldViewInterface['match'], board: typeof BoardViewSchema.Type, side: 0 | 1): readonly string[] => {
    const goals = match?.goals.filter(goal => goal.side === side) ?? [];
    // Late uploads can still be waiting for a score correction or have been declined
    if (match?.isFinal && goals.length > (match.score?.[side] ?? 0)) {
        return [];
    }
    const counts = new Map<string, number>();
    for (const goal of goals) {
        const name = board.players.find(({ personId }) => personId === goal.scorerId)?.name;

        if (isDefined(name)) {
            counts.set(name, (counts.get(name) ?? 0) + 1);
        }
    }

    return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name));
};

// Next to a running time the word for pause would read as a state
const ClockSign = ({ action, label }: { readonly action: BoardKey; readonly label: string }) =>
    action === 'start' ? (
        label
    ) : (
        <svg viewBox="0 0 16 16" aria-hidden className={styles.sign}>
            <path d={action === 'pause' ? 'M3 2h3.6v12H3zM9.4 2H13v12H9.4z' : 'M4 1.8v12.4L14 8z'} />
        </svg>
    );

export const Pitch = ({ board, view, clock, words, isKnown, onGoal, onClock, children }: PitchProps) => {
    const { teams, score, final } = view;
    const isFinal = isDefined(final);
    const result = isFinal ? teams.map((team, index) => `${teamOf(board, team).name} ${score[index]}`).join(', ') : '';
    const { isRunning, isOver, leftMs } = clock;
    const action = clockKey(isRunning, view.clock.spentMs > 0);
    const label = words(action);
    const played = Math.min(1, Math.max(0, 1 - leftMs / (board.rules.minutes * 60_000)));

    return (
        <div className={styles.pitch}>
            {([0, 1] as const).map(side => {
                const { name, look } = teamOf(board, teams[side]);
                const scorers = scorersOf(final ?? view.match, board, side);
                const goal = isFinal
                    ? [words('nextGoal', { team: name }), words('fullTime'), result, ...scorers].join(', ')
                    : words('goalOf', { team: name, score: score.join(':') });

                return (
                    <button
                        key={side}
                        type="button"
                        className={styles.goal}
                        disabled={view.waiting}
                        style={look}
                        aria-label={goal}
                        onClick={() => onGoal(side)}
                    >
                        <span className={styles.ring} aria-hidden />
                        <span className={styles.team}>{name}</span>
                        {/* A new key plays the short flash again for every goal */}
                        <span key={score[side]} className={styles.score} data-scored={score[side] > 0} data-wide={score[side] > 9}>
                            {score[side]}
                        </span>
                        <span className={styles.names}>
                            {isKnown || view.waiting || isFinal ? null : <span>{words('tapGoal')}</span>}
                            {scorers.map(scorer => (
                                <span key={scorer}>{scorer}</span>
                            ))}
                        </span>
                    </button>
                );
            })}
            <output className={isFinal ? styles.clock : boardStyles.unseen}>
                {isFinal ? (
                    <>
                        {words('fullTime')}
                        <span className={boardStyles.unseen}> {score.join(':')}</span>
                    </>
                ) : null}
            </output>
            {isFinal ? null : (
                <button
                    type="button"
                    className={styles.clock}
                    disabled={view.waiting}
                    data-state={clockState(clock)}
                    aria-label={`${label}, ${clockText(leftMs)}`}
                    onClick={onClock}
                >
                    {/* Rondo's own mark: a pass that travels around the ball */}
                    <svg viewBox="0 0 100 100" aria-hidden>
                        <circle cx="50" cy="50" r="45" className={styles.track} />
                        <circle cx="50" cy="50" r="45" className={styles.arc} pathLength={1} style={{ strokeDashoffset: 1 - played }} />
                        <g style={{ transform: `rotate(${played * 360}deg)` }} className={styles.pass}>
                            <circle cx="50" cy="5" r="5.5" />
                        </g>
                    </svg>
                    <span className={styles.time}>{clockText(leftMs)}</span>
                    <span className={styles.label}>
                        {isOver && isRunning ? words('over') : <ClockSign action={action} label={label} />}
                    </span>
                </button>
            )}
            {children}
        </div>
    );
};
