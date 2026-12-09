import { isDefined } from '@rnw-community/shared';

const payPattern = /^p:(?<op>[losuqcx])(?::(?<id>[\w-]{22}))?(?::(?<arg>[su]))?$/u;

type PayOp = 'l' | 'o' | 's' | 'u' | 'q' | 'c' | 'x';

export interface PayData {
    readonly op: PayOp;
    readonly shortId: string | null;
    readonly arg: 's' | 'u' | null;
}

const isOp = (value: string | undefined): value is PayOp => isDefined(value) && 'losuqcx'.includes(value);

const isArg = (value: string | undefined): value is 's' | 'u' => value === 's' || value === 'u';

export const parsePayData = (data: string): PayData | null => {
    const groups = payPattern.exec(data)?.groups;
    const op = groups?.op;
    const arg = groups?.arg;

    return isOp(op) ? { op, shortId: groups?.id ?? null, arg: isArg(arg) ? arg : null } : null;
};

export const payData = (op: PayOp, shortId?: string, arg?: 's' | 'u'): string =>
    ['p', op, shortId, arg].filter(part => isDefined(part)).join(':');
