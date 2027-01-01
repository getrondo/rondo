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
    type FieldActionType,
    type FieldViewInterface,
    type PairType
} from '@rondo/board';
import { EntryIdSchema, type BoardViewSchema, type PhoneSchema } from '@rondo/contracts';
import { useRef, useState } from 'react';

import { telegramBridge } from '../../@generic/provider/telegram-bridge.provider.ts';
import styles from '../../@generic/style/board.module.css';
import { useAwakeScreen } from '../hook/use-awake-screen.hook.ts';
import { useMatchClock } from '../hook/use-match-clock.hook.ts';
import { useTimeSignal } from '../hook/use-time-signal.hook.ts';
import { timeSignal } from '../provider/time-signal.provider.ts';
import { freePairs } from '../util/free-pairs.util.ts';

import { FieldPanel } from './field-panel.component.tsx';
import { LiveActions } from './live-actions.component.tsx';
import { Pitch } from './pitch.component.tsx';
import { Resting } from './resting.component.tsx';

import type { BoardWordsType } from '../../@generic/type/board-words.type.ts';
import type { PanelType } from '../type/panel.type.ts';

type Done = (typeof PhoneSchema.Type)['done'][number];

// Two goals of one team in less than a second are one goal and a shaking finger
const doubleTapMs = 900;
// A second undo is wanted sooner than a second goal
const doubleActionMs = 500;

const tapNow = () => ({ now: Date.now(), newId: () => crypto.randomUUID() });

// The same two teams come again only because the others still play on the other pitch
const isRematch = ({ isBegun, busy, teams }: FieldViewInterface, last: Done | null): boolean =>
    !isBegun && isNotEmptyArray(busy) && last?.kind === 'end' && last.teams.join('-') === teams.join('-');

interface LiveFieldProps {
    readonly change: (step: (phone: typeof PhoneSchema.Type) => typeof PhoneSchema.Type) => void;
    readonly phone: typeof PhoneSchema.Type;
    readonly board: typeof BoardViewSchema.Type;
    readonly field: 1 | 2;
    readonly isOffline: boolean;
    readonly words: BoardWordsType;
}

const useTapGuard = () => {
    const lastTap = useRef({ at: 0, on: '' });
    const isShaky = (on: string, pauseMs: number): boolean => {
        const at = tapNow().now;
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
        lastTap.current = { at: tapNow().now, on: 'sheet' };
        action();
    };
    return { isShaky, fromSheet };
};

const useField = ({ change: update, phone, board, field }: LiveFieldProps) => {
    const [panel, setPanel] = useState<PanelType>({ kind: 'idle', recorded: null });
    const [incoming, setIncoming] = useState<number | null>(null);
    const { isShaky, fromSheet } = useTapGuard();
    const view = fieldView(phone, board, field);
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
        setPanel({ kind: 'scorer', goalId, team: teams[side], isEverybody: false });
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
    const isUrgent = clock.isOver || view.isGoalLimit;
    const isChoosing = panel.kind === 'leaves' || panel.kind === 'pairs';
    const canChange = !isDefined(view.match) && freePairs(board, view.busy).some(pair => pair.join('-') !== view.teams.join('-'));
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
                    timeSignal.prepareSignal();
                    telegramBridge.feel('light');
                    change(toggleClock(field));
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
