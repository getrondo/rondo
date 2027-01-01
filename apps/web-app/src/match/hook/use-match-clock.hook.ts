import { isDefined } from '@rnw-community/shared';
import { spentOf, type FieldViewInterface } from '@rondo/board';
import { useCallback, useState, useSyncExternalStore } from 'react';

import { createClock } from '../store/create-clock.store.ts';

export const useMatchClock = ({ clock, isBegun }: Pick<FieldViewInterface, 'clock' | 'isBegun'>, minutes: number) => {
    const isRunning = isDefined(clock.startedAt);
    const [time] = useState(createClock);
    const subscribe = useCallback((notify: () => void) => time.subscribe(isRunning, notify), [time, isRunning]);
    const now = useSyncExternalStore(subscribe, time.read);
    const leftMs = minutes * 60_000 - spentOf(clock, now);

    return { isRunning, leftMs, isOver: isBegun && leftMs <= 0 };
};
