const pattern = /^act:([\da-f-]{36}):([eny])$/u;

export const actionCallback = {
    build: (actionId: string, answer: 'y' | 'e' | 'n') => `act:${actionId}:${answer}`,
    parse: (data: string) => {
        const match = pattern.exec(data);
        const answer = match?.[2];
        return answer === 'y' || answer === 'e' || answer === 'n' ? { actionId: match?.[1] ?? '', answer } : null;
    }
};
