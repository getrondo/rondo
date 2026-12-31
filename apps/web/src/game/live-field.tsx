import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    addGoal,
    choosePair,
    creditGoal,
    endMatch,
    fieldView,
    lastDone,
    toggleClock,
    undoLast,
    type FieldView
} from '@rondo/core/board/phone';
import { useRef, useState } from 'react';

import styles from './board.module.css';
import { FieldPanel, freePairs, type Panel } from './field-panel';
import { LiveActions } from './live-actions';
import { Pitch } from './pitch';
import { Resting } from './resting';
import { feel } from './telegram-bridge';
import { prepareSignal } from './time-signal';
import { useAwakeScreen, useMatchClock, useTimeSignal } from './use-clock';

import type { BoardStore } from './board-store';
import type { BoardWords } from './board-text';
import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';
import type { Pair } from '@rondo/core/record/interface/entry-body.interface';

type Done = (typeof PhoneSchema.Type)['done'][number];

// Two goals of one team in less than a second are one goal and a shaking finger
const doubleTapMs = 900;
// A second undo is wanted sooner than a second goal
const doubleActionMs = 500;

const tapNow = () => ({ now: Date.now(), newId: () => crypto.randomUUID() });

// The same two teams come again only because the others still play on the other pitch
const isRematch = ({ isBegun, busy, teams }: FieldView, last: Done | undefined): boolean =>
    !isBegun && isNotEmptyArray(busy) && last?.kind === 'end' && last.teams.join('-') === teams.join('-');

interface LiveFieldProps {
    readonly store: BoardStore;
    readonly phone: typeof PhoneSchema.Type;
    readonly board: typeof BoardViewSchema.Type;
    readonly field: 1 | 2;
    readonly isOffline: boolean;
    readonly words: BoardWords;
}

export const LiveField = ({ store, phone, board, field, isOffline, words }: LiveFieldProps) => {
    const [panel, setPanel] = useState<Panel>({ kind: 'idle', recorded: null });
    const [incoming, setIncoming] = useState<number | null>(null);
    const lastTap = useRef({ at: 0, on: '' });
    const view = fieldView(phone, board, field);
    const { teams, score } = view;
    const clock = useMatchClock(view, board.rules.minutes);
    useTimeSignal(clock.isOver, clock.isRunning);
    useAwakeScreen(clock.isRunning);
    const proposed = view.next.kind === 'pair' ? view.next.teams : null;
    const nextPair: Pair | null =
        isDefined(proposed) && isDefined(incoming) && view.resting.includes(incoming) && !proposed.includes(incoming)
            ? [proposed[0], incoming]
            : proposed;

    // Another window may have moved on, and its taps belong to the board it had
    const change = (step: (before: typeof PhoneSchema.Type, current: typeof BoardViewSchema.Type) => typeof PhoneSchema.Type) =>
        store.change(before => step(before, before.board ?? board));

    const isShaky = (on: string, pauseMs: number): boolean => {
        const at = Date.now();
        const { current } = lastTap;
        // The sheet has just closed, and the pitch lies under it
        const pause = current.on === 'sheet' ? doubleActionMs : pauseMs;

        if ((current.on === on || current.on === 'sheet') && at - current.at < pause) {
            return true;
        }

        lastTap.current = { at, on };

        return false;
    };

    const fromSheet = (action: () => void) => {
        lastTap.current = { at: Date.now(), on: 'sheet' };
        action();
    };
    const goal = (side: 0 | 1) => {
        if (isShaky(`goal ${side}`, doubleTapMs)) {
            return;
        }

        const goalId = crypto.randomUUID();
        change((before, current) => addGoal(before, current, tapNow(), { goalId, field, side }));
        feel('goal');
        setPanel({ kind: 'scorer', goalId, team: teams[side], isEverybody: false });
    };
    const finish = (options: { readonly leaves?: number; readonly pair?: Pair } = {}) => {
        const { leaves, pair } = options;
        change((before, current) => {
            const ended = endMatch(before, current, tapNow(), { field, ...(isDefined(leaves) ? { leaves } : {}) });

            return isDefined(pair) ? choosePair(ended, field, pair) : ended;
        });
        feel('light');
        setIncoming(null);
        setPanel({ kind: 'idle', recorded: { teams, score } });
    };
    // The buttons change their meaning after a tap, so a shaking finger would do the next thing too
    const act = (action: () => void) => {
        if (!isShaky('action', doubleActionMs)) {
            action();
        }
    };
    const goOn = () => {
        if (!view.isBegun) {
            setPanel({ kind: 'pairs' });
        } else if (isDefined(nextPair)) {
            finish(isDefined(incoming) ? { pair: nextPair } : {});
        } else if (isNotEmptyArray(view.resting)) {
            setPanel({ kind: 'leaves' });
        } else {
            finish();
        }
    };
    const undo = () => {
        store.change(before => undoLast(before, tapNow(), field));
        feel('light');
        setPanel({ kind: 'idle', recorded: null });
    };
    // Whoever recorded one goal knows how
    const isKnown = isNotEmptyArray(phone.done);
    const last = lastDone(phone, field);
    const isUrgent = clock.isOver || view.isGoalLimit;
    const isChoosing = panel.kind === 'leaves' || panel.kind === 'pairs';
    const canChange = !isDefined(view.match) && freePairs(board, view.busy).some(pair => pair.join('-') !== teams.join('-'));
    // A match began with the wrong teams
    const isRescue = view.isBegun && !clock.isOver && canChange;

    return (
        <>
            <Pitch
                board={board}
                view={view}
                clock={clock}
                words={words}
                isKnown={isKnown}
                onGoal={goal}
                onClock={() => {
                    prepareSignal();
                    feel('light');
                    change((before, current) => toggleClock(before, current, field, Date.now()));
                    setPanel(shown => (shown.kind === 'idle' ? { kind: 'idle', recorded: null } : shown));
                }}
            >
                <FieldPanel
                    panel={panel}
                    board={board}
                    view={view}
                    isOffline={isOffline}
                    isRematch={isRematch(view, last)}
                    canChange={isDefined(last) && isRescue}
                    words={words}
                    onPanel={next => fromSheet(() => setPanel(next))}
                    onCredit={credit => store.change(before => creditGoal(before, tapNow(), credit))}
                    onLeaves={team => fromSheet(() => finish({ leaves: team }))}
                    onPair={pair =>
                        fromSheet(() => {
                            store.change(before => choosePair(before, field, pair));
                            setPanel({ kind: 'idle', recorded: null });
                        })
                    }
                />
            </Pitch>
            {/* It keeps its room while another question is open */}
            <Resting board={board} view={view} nextPair={isChoosing ? null : nextPair} words={words} onIncoming={setIncoming} />
            <p role="status" className={styles.unseen}>
                {view.isGoalLimit ? words('limit') : ''}
            </p>
            <LiveActions
                board={board}
                view={view}
                last={last}
                nextPair={nextPair}
                isUrgent={isUrgent}
                isChoosing={isChoosing}
                canChange={canChange}
                isRescue={isRescue}
                words={words}
                onUndo={() => act(undo)}
                onChange={() => act(() => setPanel({ kind: 'pairs' }))}
                onGoOn={() => act(goOn)}
            />
        </>
    );
};
