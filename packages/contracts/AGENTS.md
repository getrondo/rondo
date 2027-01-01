# @rondo/contracts

Follow the [root rules](../../AGENTS.md) and [module plan](../../docs/architecture/modules.md). Read the installed `node_modules/effect/AGENTS.md` before writing Effect code.

This package owns Rondo's stored and sent shapes. Export them through `src/index.ts`. Derive id types from their branded schemas. Keep synthetic id decoders in `src/testing.ts` and its testing module. Depend only on Effect. Keep filesystem checks, database access, Telegram calls and browser code in consumers.

Keep wire codes and enum order stable. Decode each settings section separately with `CommunitySettingsSchema.mapFields(Struct.pick([...]))`. Read old rows leniently and use `onExcessProperty: 'error'` on writes. Only proposed actions can run. Some decided payloads retain enough fields to decode as actions after cleanup.

Run `bun run typecheck --filter=@rondo/contracts`, `bun run test --filter=...@rondo/contracts` and `bun run lint` at the root. Keep synthetic fixtures compatible in both directions.
