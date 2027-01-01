import { useEffect } from 'react';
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
