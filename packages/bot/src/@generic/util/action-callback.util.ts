import { isDefined } from '@rnw-community/shared';
import { ActionIdSchema, type ActionIdType } from '@rondo/contracts';
const pattern = /^act:([\da-f-]{36}):([eny])$/u;

export const actionCallback = {
    build: (actionId: ActionIdType, answer: 'y' | 'e' | 'n') => `act:${actionId}:${answer}`,
    parse: (data: string) => {
        const match = pattern.exec(data);
        const answer = match?.[2];
        const id = match?.[1];
        return isDefined(id) && (answer === 'y' || answer === 'e' || answer === 'n') ? { actionId: ActionIdSchema.make(id), answer } : null;
    }
};
