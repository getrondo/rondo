import { isDefined } from '@rnw-community/shared';

const payPattern = /^p:(?<op>[locx])(?::(?<id>[\w-]{22}))?$/u;

type PayOp = 'l' | 'o' | 'c' | 'x';

export interface PayData {
    readonly op: PayOp;
    readonly shortId: string | null;
}

const isOp = (value: string | undefined): value is PayOp => isDefined(value) && 'locx'.includes(value);

export const parsePayData = (data: string): PayData | null => {
    const groups = payPattern.exec(data)?.groups;
    const op = groups?.op;

    return isOp(op) ? { op, shortId: groups?.id ?? null } : null;
};

export const payData = (op: PayOp, shortId?: string): string => ['p', op, shortId].filter(part => isDefined(part)).join(':');
