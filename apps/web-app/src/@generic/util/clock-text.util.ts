export const clockText = (leftMs: number): string => {
    const seconds = Math.ceil(Math.abs(leftMs) / 1000);

    return `${leftMs < 0 ? '+' : ''}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
