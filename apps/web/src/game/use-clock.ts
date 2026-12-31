import { isDefined } from '@rnw-community/shared';
import { spentOf, type FieldViewInterface } from '@rondo/board';
import { useEffect, useRef, useState } from 'react';

import { feel } from './telegram-bridge';
import { playSignal } from './time-signal';

const tickMs = 250;

const useNow = (isRunning: boolean): number => {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const update = () => setNow(Date.now());
        update();
        const timer = isRunning ? setInterval(update, tickMs) : null;
        document.addEventListener('visibilitychange', update);

        return () => {
            document.removeEventListener('visibilitychange', update);

            if (isDefined(timer)) {
                clearInterval(timer);
            }
        };
    }, [isRunning]);

    return now;
};

export const useMatchClock = ({ clock, isBegun }: Pick<FieldViewInterface, 'clock' | 'isBegun'>, minutes: number) => {
    const isRunning = isDefined(clock.startedAt);
    const now = useNow(isRunning);
    const leftMs = minutes * 60_000 - spentOf(clock, now);

    return { isRunning, leftMs, isOver: isBegun && leftMs <= 0 };
};

// The time signal never ends a match. It only tells the players
export const useTimeSignal = (isOver: boolean, isRunning: boolean) => {
    const wasOver = useRef(isOver);

    useEffect(() => {
        if (isOver && !wasOver.current && isRunning) {
            feel('signal');
            playSignal();
        }

        wasOver.current = isOver;
    }, [isOver, isRunning]);
};

export const useAwakeScreen = (isRunning: boolean) => {
    useEffect(() => {
        let lock: WakeLockSentinel | null = null;
        const gone = new AbortController();
        const ask = async () => {
            if (!isRunning || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) {
                return;
            }

            // A low battery may refuse it, and then the clock still counts from its start
            lock = await navigator.wakeLock.request('screen').catch(() => null);

            if (gone.signal.aborted) {
                await lock?.release();
            }
        };
        void ask();
        const again = () => void ask();
        document.addEventListener('visibilitychange', again);

        return () => {
            gone.abort();
            document.removeEventListener('visibilitychange', again);
            void lock?.release();
        };
    }, [isRunning]);
};
