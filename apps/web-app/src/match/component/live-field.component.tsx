import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    addGoal,
    choosePair,
    creditGoal,
    endMatch,
    fieldView,
    lastDone,
    recordOf,
    toggleClock,
    undoLast,
    type FieldActionType,
    type PairType
} from '@rondo/board';
import { EntryIdSchema, type BoardViewSchema, type PhoneSchema } from '@rondo/contracts';
import { useLayoutEffect, useRef, useState } from 'react';

import { telegramBridge } from '../../@generic/provider/telegram-bridge.provider.ts';
import styles from '../../@generic/style/board.module.css';
import { useAwakeScreen } from '../hook/use-awake-screen.hook.ts';
import { useMatchClock } from '../hook/use-match-clock.hook.ts';
import { useTimeSignal } from '../hook/use-time-signal.hook.ts';
import { timeSignal } from '../provider/time-signal.provider.ts';

import { FieldPanel } from './field-panel.component.tsx';
import { LiveActions } from './live-actions.component.tsx';
import { Pitch } from './pitch.component.tsx';
import { Resting } from './resting.component.tsx';

import type { BoardWordsType } from '../../@generic/type/board-words.type.ts';
import type { PanelType } from '../type/panel.type.ts';

// Two goals of one team in less than a second are one goal and a shaking finger
const doubleTapMs = 900;
// A second undo is wanted sooner than a second goal
const doubleActionMs = 500;
// The new match starts under the same thumb that just finished the last one
const restartMs = 1500;

const tapNow = () => ({ now: Date.now(), newId: () => crypto.randomUUID() });

interface LiveFieldProps {
    readonly change: (step: (phone: typeof PhoneSchema.Type) => typeof PhoneSchema.Type) => void;
    readonly phone: typeof PhoneSchema.Type;
    readonly board: typeof BoardViewSchema.Type;
    readonly field: 1 | 2;
    readonly isOffline: boolean;
    readonly words: BoardWordsType;
}

const useTapGuard = (finalId: string | undefined) => {
    const lastTap = useRef({ at: 0, on: '' });
    const previous = useRef(finalId);
    useLayoutEffect(() => {
        if (isDefined(finalId) && previous.current !== finalId) {
            lastTap.current = { at: performance.now(), on: 'action' };
        }
        previous.current = finalId;
    }, [finalId]);

    const isShaky = (on: string, pauseMs: number): boolean => {
        const at = performance.now();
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
        lastTap.current = { at: performance.now(), on: 'sheet' };
        action();
    };
    return { isShaky, fromSheet };
};

const useField = ({ change: update, phone, board, field }: LiveFieldProps) => {
    const [panel, setPanel] = useState<PanelType>({ kind: 'idle', recorded: null });
    const [incoming, setIncoming] = useState<number | null>(null);
    const view = fieldView(phone, board, field);
    const { isShaky, fromSheet } = useTapGuard(view.final?.id);
    const { teams, score } = view;
    const clock = useMatchClock(view, board.rules.minutes);
    useTimeSignal(clock.isOver, clock.isRunning);
    useAwakeScreen(clock.isRunning);
    const proposed = view.next.kind === 'pair' ? view.next.teams : null;
    const nextPair: PairType | null =
        isDefined(proposed) && isDefined(incoming) && view.resting.includes(incoming) && !proposed.includes(incoming)
            ? [proposed[0], incoming]
            : proposed;

    // Another window may have moved on, and its taps belong to the board it had
    const change = (step: FieldActionType) => update(before => step(before, before.board ?? board, tapNow()));

    const goal = (side: 0 | 1) => {
        if (isShaky(`goal ${side}`, doubleTapMs)) {
            return;
        }

        const goalId = EntryIdSchema.make(crypto.randomUUID());
        change(addGoal(field, side, goalId));
        telegramBridge.feel('goal');
        setPanel({ kind: 'scorer', goalId, team: teams[side], isEverybody: false, isNewMatch: isDefined(view.final) });
    };
    const finish = (options: { readonly leaves?: number; readonly pair?: PairType } = {}) => {
        const { leaves, pair } = options;
        change((before, current, tap) => {
            const ended = endMatch(field, leaves)(before, current, tap);

            return isDefined(pair) ? choosePair(ended, field, pair) : ended;
        });
        telegramBridge.feel('light');
        setIncoming(null);
        setPanel({ kind: 'idle', recorded: { teams, score } });
    };
    // The buttons change their meaning after a tap, so a shaking finger would do the next thing too
    const act = (action: () => void, pauseMs = doubleActionMs) => {
        if (!isShaky('action', pauseMs)) {
            action();
        }
    };
    const goOn = () => {
        if (!view.isBegun) {
            setPanel({ kind: 'pairs' });
        } else if (isDefined(nextPair)) {
            finish(isDefined(incoming) ? { pair: nextPair } : {});
        } else if (view.next.kind !== 'shared' && isNotEmptyArray(view.resting)) {
            setPanel({ kind: 'leaves' });
        } else {
            finish();
        }
    };
    const undo = () => {
        update(before => undoLast(before, tapNow(), field));
        telegramBridge.feel('light');
        setPanel({ kind: 'idle', recorded: null });
    };
    return { view, clock, goal, change, setPanel, panel, fromSheet, finish, nextPair, setIncoming, act, undo, goOn };
};

export const LiveField = (props: LiveFieldProps) => {
    const { change: update, board, phone, field, isOffline, words } = props;
    const { view, clock, goal, change, setPanel, panel, fromSheet, finish, nextPair, setIncoming, act, undo, goOn } = useField(props);
    // Whoever recorded one goal knows how
    const isKnown = isNotEmptyArray(phone.done);
    const last = lastDone(phone, field);
    const previousScore =
        board.teams.length === 2 && last?.kind === 'end' ? recordOf(board, phone.pending).byId.get(last.matchId)?.score : null;
    const onClock = () => {
        timeSignal.prepareSignal();
        telegramBridge.feel('light');
        change(toggleClock(field));
        setPanel(shown => (shown.kind === 'idle' ? { kind: 'idle', recorded: null } : shown));
    };
    const isUrgent = clock.isOver || view.isGoalLimit;
    const isChoosing = panel.kind === 'leaves' || panel.kind === 'pairs';
    // A match began with the wrong teams
    const isRescue = view.isBegun && !clock.isOver && view.canChange;

    return (
        <>
            <Pitch board={board} view={view} clock={clock} words={words} isKnown={isKnown} onGoal={goal} onClock={onClock}>
                <FieldPanel
                    panel={panel}
                    board={board}
                    view={view}
                    isOffline={isOffline}
                    canChange={isDefined(last) && isRescue}
                    words={words}
                    onPanel={next => fromSheet(() => setPanel(next))}
                    onCredit={credit => update(before => creditGoal(before, tapNow(), credit))}
                    onLeaves={team => fromSheet(() => finish({ leaves: team }))}
                    onPair={pair =>
                        fromSheet(() => {
                            update(before => choosePair(before, field, pair));
                            setPanel({ kind: 'idle', recorded: null });
                        })
                    }
                />
            </Pitch>
            {/* It keeps its room while another question is open */}
            <Resting board={board} view={view} nextPair={isChoosing ? null : nextPair} words={words} onIncoming={setIncoming} />
            <output className={styles.unseen}>{view.isGoalLimit ? words('limit') : ''}</output>
            <LiveActions
                board={board}
                view={view}
                last={last}
                previousScore={previousScore}
                nextPair={nextPair}
                isUrgent={isUrgent}
                isChoosing={isChoosing}
                isRescue={isRescue}
                words={words}
                onUndo={() => act(undo)}
                onChange={() => act(() => setPanel({ kind: 'pairs' }))}
                onGoOn={() => (isDefined(view.final) ? act(onClock, restartMs) : act(goOn))}
            />
        </>
    );
};
