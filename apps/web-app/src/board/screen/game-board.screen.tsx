'use client';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { fieldView } from '@rondo/board';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import Image from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { telegramBridge } from '../../@generic/provider/telegram-bridge.provider.ts';
import styles from '../../@generic/style/board.module.css';
import { boardWords } from '../../@generic/util/board-words.util.ts';
import { clockText } from '../../@generic/util/clock-text.util.ts';
import { readLaunch } from '../../@generic/util/read-launch.util.ts';
import { LiveField } from '../../match/component/live-field.component.tsx';
import { useMatchClock } from '../../match/hook/use-match-clock.hook.ts';
import { RecordTable } from '../../record/component/record-table.component.tsx';
import { MatchMark } from '../../team/component/match-mark.component.tsx';
import { createBoardStore } from '../store/create-board.store.ts';

import type { BoardWordsType } from '../../@generic/type/board-words.type.ts';
import type { BoardViewSchema, LocaleEnum, PhoneSchema } from '@rondo/contracts';

type BoardKey = Parameters<BoardWordsType>[0];

type BoardStore = ReturnType<typeof createBoardStore>;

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

const Status = ({ words, count, isOffline }: { readonly words: BoardWordsType; readonly count: number; readonly isOffline: boolean }) => {
    const online = words(count > 0 ? 'sending' : 'sent');
    const isWaiting = isOffline && count > 0;
    const offline = words(isWaiting ? 'waiting' : 'offline');
    const text = isOffline ? offline : online;

    return (
        <output className={styles.status} data-waiting={isWaiting}>
            {text}
        </output>
    );
};

interface PitchProps {
    readonly phone: typeof PhoneSchema.Type;
    readonly board: typeof BoardViewSchema.Type;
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

const OpenBoard = ({ store, fallback }: { readonly store: BoardStore; readonly fallback: LocaleEnum }) => {
    const { phone, problem, isOffline, isKept, locale: lastLocale } = useSyncExternalStore(store.subscribe, store.read);
    const [field, setField] = useState<1 | 2>(1);
    const { board } = phone;
    const locale = lastLocale ?? fallback;
    const words = boardWords(locale);
    useEffect(() => {
        document.documentElement.lang = locale;
    }, [locale]);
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
                <button type="button" className={styles.main} onClick={telegramBridge.closeBoard}>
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
                    <fieldset className={styles.fields}>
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
                    </fieldset>
                ) : null}
                {pitches.map(entry => (
                    // The hidden pitch keeps its question and its time signal
                    <div key={entry} className={styles.pitch} hidden={isSplit && field !== entry}>
                        <LiveField change={store.change} phone={phone} board={board} field={entry} isOffline={isOffline} words={words} />
                    </div>
                ))}
            </div>
            <RecordTable board={board} pending={phone.pending} words={words} />
        </main>
    );
};

const openBoard = () => {
    const launch = readLaunch();
    const store = createBoardStore({
        ...launch,
        run: async delivery => await browserRuntime.runPromise(delivery)
    });
    document.documentElement.lang = launch.locale;
    document.documentElement.dataset.theme = launch.isDark ? 'dark' : 'light';
    telegramBridge.openFully(launch.isDark ? '#1a111e' : '#fff6e6');
    return { launch, store };
};

const createLaunch = () => {
    let opened: ReturnType<typeof openBoard> | null = null;
    return {
        subscribe: (notify: () => void) => {
            opened ??= openBoard();
            notify();
            return () => {
                // The launch belongs to this mount and has no event listeners
            };
        },
        read: () => opened
    };
};

export const GameBoard = () => {
    const [launch] = useState(createLaunch);
    const opened = useSyncExternalStore(launch.subscribe, launch.read, () => null);

    if (!isDefined(opened)) {
        return <main className={styles.message} aria-busy />;
    }

    return isNotEmptyString(opened.launch.gameId) && isNotEmptyString(opened.launch.initData) ? (
        <OpenBoard store={opened.store} fallback={opened.launch.locale} />
    ) : (
        <Message title={boardWords(opened.launch.locale)('noGame')} />
    );
};
