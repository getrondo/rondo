// The browser floor of the lint rules leaves out `toReversed`, and nothing here may reverse in place
export const newestFirst = <Row>(rows: readonly Row[]): Row[] =>
    rows.flatMap((_row, index) => rows.slice(rows.length - 1 - index, rows.length - index));
