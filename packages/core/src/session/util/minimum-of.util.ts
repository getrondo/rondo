export const minimumOf = (minimum: number | null | undefined, maximum: number | null, fields: number | null | undefined) =>
    Math.min(minimum ?? 10 * Math.max(1, fields ?? 1), maximum ?? Infinity);
