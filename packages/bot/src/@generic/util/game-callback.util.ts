export const gameCallback = {
    build: (op: string, id: string | number, ...args: readonly (string | number | bigint)[]) => ['c', op, id, ...args].join(':'),
    parse: (data: string) => {
        const [family, op = '', id = '', ...args] = data.split(':');
        return family === 'c' ? ({ family, op, id, args } as const) : null;
    }
};
