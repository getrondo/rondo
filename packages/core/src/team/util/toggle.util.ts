export const toggle = (values: readonly string[], value: string): string[] =>
    values.includes(value) ? values.filter(entry => entry !== value) : [...values, value];
