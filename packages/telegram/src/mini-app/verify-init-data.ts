import { createHmac, timingSafeEqual } from 'node:crypto';

import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { InvalidInitDataError } from '../error/invalid-init-data.error';

// A phone may deliver an evening days later, when it has a network again
const validForMs = 7 * 24 * 60 * 60_000;

const decodeUser = Schema.decodeUnknownEffect(
    Schema.fromJsonString(Schema.Struct({ id: Schema.Int, language_code: Schema.optionalKey(Schema.String) }))
);

const hmac = (key: string | Buffer, data: string): Buffer => createHmac('sha256', key).update(data).digest();

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export const verifyInitData = Effect.fn('Telegram.verifyInitData')(function* (raw: string, token: Redacted.Redacted, now: Date) {
    const fields = [...new URLSearchParams(raw)];
    const valueOf = (name: string) => fields.find(([key]) => key === name)?.[1] ?? '';
    const checked = fields
        .filter(([key]) => key !== 'hash')
        .map(([key, value]) => `${key}=${value}`)
        .toSorted()
        .join('\n');
    const expected = hmac(hmac('WebAppData', Redacted.value(token)), checked);
    const received = Buffer.from(valueOf('hash'), 'hex');

    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        return yield* InvalidInitDataError.make({ reason: 'forged' });
    }

    if (!(now.getTime() - Number(valueOf('auth_date')) * 1000 < validForMs)) {
        return yield* InvalidInitDataError.make({ reason: 'expired' });
    }

    const user = yield* decodeUser(valueOf('user')).pipe(Effect.mapError(() => InvalidInitDataError.make({ reason: 'malformed' })));

    return { tgUserId: BigInt(user.id), languageCode: user.language_code ?? null };
});
