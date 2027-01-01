import { isDefined } from '@rnw-community/shared';
export const groupCallback = {
    build: (op: string, chatId?: number | bigint) => (isDefined(chatId) ? `g:${op}:${chatId}` : `g:${op}`),
    parse: (data: string) => {
        const [family, op = '', ...args] = data.split(':');
        const chatId = Number(args.at(-1));
        const [value] = args;
        return family === 'g' ? ({ family, op, value, chatId } as const) : null;
    }
};
