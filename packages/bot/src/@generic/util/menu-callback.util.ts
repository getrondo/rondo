export const menuCallback = {
    build: (screen: string, ...args: readonly (string | number)[]) => ['m', screen, ...args].join(':'),
    parse: (data: string) => {
        const [family, screen = '', id = '', ...args] = data.split(':');
        return family === 'm' ? ({ family, screen, id, args } as const) : null;
    }
};
