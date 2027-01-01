import { createHmac } from 'node:crypto';

import { layer, expect, it } from '@effect/vitest';
import { LocaleEnum, SessionIdSchema, GameLinkSchema, MiniAppUserSchema } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import { boardLinkOf } from '@rondo/core';
import { CoreTestLayer } from '@rondo/core/testing';
import { verifyInitData } from '@rondo/telegram';
import * as ConfigProvider from 'effect/ConfigProvider';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { fromShortId } from '../../src/@generic/util/from-short-id.util.ts';
import { BoardService } from '../../src/board/service/board.service.ts';

const launch = ConfigProvider.layer(
    ConfigProvider.fromUnknown({
        VERCEL_PROJECT_PRODUCTION_URL: 'board.test',
        TELEGRAM_BOARD_LINK: 'https://example.test/bot'
    })
);

const now = new Date(1000);

layer(BoardService.layer.pipe(Layer.provide(CoreTestLayer), Layer.merge(launch)), { timeout: 60_000 })('board links', suite => {
    suite.effect('keeps the query parameter and opaque short id of both launch links', () =>
        Effect.gen(function* () {
            const { boardPageOf } = yield* BoardService;

            const id = testId.session('00000000-0000-4000-8000-000000000001');
            const page = yield* boardPageOf(id, LocaleEnum.DE);
            const link = yield* boardLinkOf(id);
            for (const [url, base] of [
                [page, 'https://board.test/game?g='],
                [link, 'https://example.test/bot?startapp=']
            ] as const) {
                const query = Object.fromEntries(new URL(url ?? '').searchParams);
                const value = yield* Schema.decodeUnknownEffect(GameLinkSchema)(query);
                const wire = yield* Schema.encodeEffect(GameLinkSchema)(value);
                const short = 'g' in wire ? wire.g : wire.startapp;
                expect(url).toBe(`${base}AAAAAAAAQACAAAAAAAAAAQ${'g' in wire ? '&locale=de' : ''}`);
                expect(wire).toStrictEqual(query);
                expect(fromShortId(short, SessionIdSchema)).toBe(id);
            }
            expect(Schema.is(GameLinkSchema)({ start_param: 'short' })).toBe(false);
            expect(Schema.is(GameLinkSchema)({ g: 1 })).toBe(false);
        })
    );
});

it.effect('passes users with and without a language through the launch reader', () =>
    Effect.gen(function* () {
        const token = 'synthetic';
        const key = createHmac('sha256', 'WebAppData').update(token).digest();
        for (const fixture of [{ id: 8 }, { id: 9, language_code: 'uk' }]) {
            const user = yield* Schema.decodeEffect(MiniAppUserSchema)(fixture);
            const json = yield* Schema.encodeEffect(Schema.fromJsonString(MiniAppUserSchema))(user);
            expect(json).toBe(JSON.stringify(fixture));
            const hash = createHmac('sha256', key).update(`auth_date=1\nuser=${json}`).digest('hex');
            const fields = new URLSearchParams({ auth_date: '1', user: json, hash });
            const verified = yield* verifyInitData(fields.toString(), Redacted.make(token), now);
            expect(verified).toStrictEqual({ tgUserId: BigInt(fixture.id), languageCode: fixture.language_code ?? null });
        }
        expect(Schema.is(MiniAppUserSchema)({ id: '8' })).toBe(false);
    })
);
