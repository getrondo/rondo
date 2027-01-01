import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

export const fromShortId = <Id extends Schema.ConstraintDecoder<string>>(shortId: string, schema: Id): Id['Type'] | null => {
    const hex = Buffer.from(shortId, 'base64url').toString('hex');
    if (shortId.length !== 22 || !/^[\da-f]{32}$/u.test(hex)) {
        return null;
    }
    const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;

    return Option.getOrNull(Schema.decodeOption(schema)(uuid));
};
