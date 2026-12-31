'use client';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { fieldView } from '@rondo/core/board/phone';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import Image from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { createBoardStore, type BoardStore } from './board-store';
import { boardWords, type BoardKey, type BoardWords } from './board-text';
import styles from './board.module.css';
import { LiveField } from './live-field';
import { RecordTable } from './record-table';
import { MatchMark } from './team-mark';
import { closeBoard, openFully, readLaunch, type Launch } from './telegram-bridge';
import { useMatchClock } from './use-clock';
import { clockText } from './utils/clock-text.util';

import type { BoardView } from '@rondo/core/board/board-view.model';
import type { Phone } from '@rondo/core/board/phone.model';

const refreshMs = 15_000;
const browserRuntime = ManagedRuntime.make(FetchHttpClient.layer);

const problems: Readonly<Record<string, BoardKey>> = {
    open_again: 'openAgain',
    not_a_player: 'notPlayer',
    session_not_found: 'noGame',
    record_closed: 'closed',
    record_full: 'full',
    game_not_started: 'notStarted'
};

const Message = ({ title, hint, action }: { readonly title: string; readonly hint?: string; readonly action?: React.ReactNode }) => (
    <main className={styles.message}>
        <Image src="/icon-192.png" alt="" width={96} height={96} unoptimized priority />
        <h1>{title}</h1>
        {isDefined(hint) ? <p>{hint}</p> : null}
        {action}
    </main>
);

const useDelivery = (store: BoardStore) => {
    useEffect(() => {
        const send = () => {
            if (document.visibilityState === 'visible') {
                void store.sync();
            }
        };
        send();
        const timer = setInterval(send, refreshMs);
        window.addEventListener('online', send);
        window.addEventListener('storage', store.reread);
        document.addEventListener('visibilitychange', send);

        return () => {
            clearInterval(timer);
            window.removeEventListener('online', send);
            window.removeEventListener('storage', store.reread);
            document.removeEventListener('visibilitychange', send);
        };
    }, [store]);
};

const Status = ({ words, count, isOffline }: { readonly words: BoardWords; readonly count: number; readonly isOffline: boolean }) => {
    const online = words(count > 0 ? 'sending' : 'sent');
    const isWaiting = isOffline && count > 0;
    const offline = words(isWaiting ? 'waiting' : 'offline');
    const text = isOffline ? offline : online;

    return (
        <p className={styles.status} data-waiting={isWaiting} role="status">
            {text}
        </p>
    );
};

interface PitchProps {
    readonly phone: Phone;
    readonly board: BoardView;
    readonly field: 1 | 2;
}

const PitchTab = ({
    phone,
    board,
    field,
    label,
    isShown,
    onShow
}: PitchProps & { readonly label: string; readonly isShown: boolean; readonly onShow: () => void }) => {
    const view = fieldView(phone, board, field);
    const { isOver, isRunning, leftMs } = useMatchClock(view, board.rules.minutes);
    const hasClock = isRunning || view.clock.spentMs > 0;

    return (
        <button type="button" aria-pressed={isShown} onClick={onShow}>
            <small>{label}</small>
            {hasClock ? (
                <span data-over={isOver}>
                    {isRunning ? '' : '⏸\uFE0E '}
                    {clockText(leftMs)}
                </span>
            ) : null}
            <MatchMark board={board} teams={view.teams} score={view.score} />
        </button>
    );
};

const OpenBoard = ({ store, words }: { readonly store: BoardStore; readonly words: BoardWords }) => {
    const { phone, problem, isOffline, isKept } = useSyncExternalStore(store.subscribe, store.read);
    const [field, setField] = useState<1 | 2>(1);
    const { board } = phone;
    useDelivery(store);

    const problemText = isDefined(problem) ? words(problems[problem] ?? 'failed') : null;

    if (!isDefined(board)) {
        const retry = (
            <button type="button" className={styles.main} onClick={() => void store.sync()}>
                {words('retry')}
            </button>
        );

        if (problem === 'open_again') {
            const close = (
                <button type="button" className={styles.main} onClick={closeBoard}>
                    {words('close')}
                </button>
            );

            return <Message title={words('openAgain')} action={close} />;
        }

        if (isDefined(problemText)) {
            return <Message title={problemText} action={problem === 'failed' ? retry : null} />;
        }

        return isOffline ? (
            <Message title={words('offline')} hint={words('offlineHint')} action={retry} />
        ) : (
            <Message title={words('loading')} />
        );
    }

    if (board.teams.length < 2) {
        return <Message title={words('noTeams')} />;
    }

    const isSplit = board.rules.fieldCount === 2 && board.teams.length > 3;
    const pitches = isSplit ? ([1, 2] as const) : ([1] as const);
    const keptText = problem === 'open_again' || problem === 'failed' || problem === 'record_full' ? ` ${words('kept')}` : '';
    const isUnsafe = !isKept && isNotEmptyArray(phone.pending);

    return (
        <main className={styles.board}>
            <div className={styles.live}>
                <header className={styles.header}>
                    <h1>{board.title}</h1>
                    {isDefined(problemText) || isUnsafe ? null : (
                        <Status words={words} count={phone.pending.length} isOffline={isOffline} />
                    )}
                </header>
                {isDefined(problemText) || isUnsafe ? (
                    <p className={styles.problem} role="alert">
                        {isUnsafe ? words('notKept') : `${problemText}${keptText}`}
                    </p>
                ) : null}
                {isSplit ? (
                    <div className={styles.fields} role="group">
                        {pitches.map(entry => (
                            <PitchTab
                                key={entry}
                                phone={phone}
                                board={board}
                                field={entry}
                                label={words('field', { field: entry })}
                                isShown={field === entry}
                                onShow={() => setField(entry)}
                            />
                        ))}
                    </div>
                ) : null}
                {pitches.map(entry => (
                    // The hidden pitch keeps its question and its time signal
                    <div key={entry} className={styles.pitch} hidden={isSplit && field !== entry}>
                        <LiveField store={store} phone={phone} board={board} field={entry} isOffline={isOffline} words={words} />
                    </div>
                ))}
            </div>
            <RecordTable board={board} pending={phone.pending} words={words} />
        </main>
    );
};

export const GameBoard = () => {
    const [opened, setOpened] = useState<{ readonly launch: Launch; readonly store: BoardStore } | null>(null);

    useEffect(() => {
        const launch = readLaunch();
        const store = createBoardStore({
            ...launch,
            run: async delivery => await browserRuntime.runPromise(delivery)
        });
        document.documentElement.lang = launch.locale;
        document.documentElement.dataset.theme = launch.isDark ? 'dark' : 'light';
        openFully(launch.isDark ? '#1a111e' : '#fff6e6');
        setOpened({ launch, store });
    }, []);

    if (!isDefined(opened)) {
        return <main className={styles.message} aria-busy />;
    }

    const words = boardWords(opened.launch.locale);

    return isNotEmptyString(opened.launch.gameId) && isNotEmptyString(opened.launch.initData) ? (
        <OpenBoard store={opened.store} words={words} />
    ) : (
        <Message title={words('noGame')} />
    );
};
