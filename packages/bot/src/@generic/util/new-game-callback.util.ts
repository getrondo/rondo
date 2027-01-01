import { isDefined } from '@rnw-community/shared';
export const newGameCallback = {
    build: (revision: number, op: string, arg?: string) => `n:${revision}:${op}${isDefined(arg) ? `:${arg}` : ''}`,
    parse: (data: string) => {
        const [family, revision = '', op = '', arg = ''] = data.split(':');
        return family === 'n' ? ({ family, revision, op, arg } as const) : null;
    }
};
