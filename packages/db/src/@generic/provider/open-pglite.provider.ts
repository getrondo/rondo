import { PGlite } from '@electric-sql/pglite';
import { btree_gist as btreeGist } from '@electric-sql/pglite/contrib/btree_gist';
import * as Effect from 'effect/Effect';

export const openPglite = (snapshot?: Blob) =>
    Effect.acquireDisposable(
        Effect.promise(() => PGlite.create({ extensions: { btree_gist: btreeGist }, ...(snapshot ? { loadDataDir: snapshot } : {}) }))
    );
