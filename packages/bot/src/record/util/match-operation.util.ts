import { isDefined } from '@rnw-community/shared';

const operations = [
    ['a', 'open'],
    ['i', 'pairs'],
    ['j', 'select'],
    ['k', 'fields'],
    ['b', 'score'],
    ['f', 'score'],
    ['c', 'score'],
    ['h', 'score'],
    ['s', 'result'],
    ['v', 'result'],
    ['e', 'remove'],
    ['u', 'remove'],
    ['l', 'draw']
] as const;

export const matchOperation = (token: string) => {
    const operation = operations.find(([op]) => op === token);
    if (!isDefined(operation)) {
        return null;
    }
    const [op, route] = operation;

    return { op, route, writes: route === 'result' || route === 'remove' || route === 'draw' };
};
