const chunkSize = 500;

export const chunks = <Item>(items: readonly Item[], size = chunkSize): Item[][] =>
    Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
