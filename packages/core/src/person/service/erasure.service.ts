import { isEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { type CommunityIdType, type PersonIdType, AliasResolutionEnum, MembershipStatusEnum } from '@rondo/contracts';
import {
    DbService,
    signupPreference,
    signupNotice,
    gamePost,
    homeColour,
    membership,
    person,
    personAlias,
    roleGrant,
    telegramAccount,
    GamePostKindEnum
} from '@rondo/db';
import { and, inArray, ne, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { erasedName } from '../constant/erased-name.constant.ts';
import { ErasePreviewError } from '../error/erase-preview.error.ts';
import { ErasureRepository } from '../repository/erasure.repository.ts';

import { NicknameMaskService } from './nickname-mask.service.ts';
import { PersonService } from './person.service.ts';

interface Erasure {
    readonly communityId: CommunityIdType;
    readonly personId: PersonIdType;
}

const mergedInto = (personId: PersonIdType) => sql`(
    with recursive merged as (
        select ${personId}::uuid as id union select gone.id from identity.person gone join merged on gone.merged_into_person_id = merged.id
    ) select id from merged
)`;

export class ErasureService extends Context.Service<ErasureService>()('@rondo/core/ErasureService', {
    make: Effect.gen(function* () {
        const gamePostService = yield* GamePostService;
        const auditService = yield* AuditService;
        const db = yield* DbService;
        const personService = yield* PersonService;
        const erasureRepository = yield* ErasureRepository;
        const nicknameMaskService = yield* NicknameMaskService;

        const eraseInLock = Effect.fn('ErasureService.eraseInLock')(function* ({ communityId, personId }: Erasure) {
            if (!(yield* personService.belongTo(communityId, [personId]))) {
                return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
            }

            yield* db
                .select({ id: signupPreference.id })
                .from(signupPreference)
                .where(sql`${signupPreference.personId} in ${mergedInto(personId)}`)
                .orderBy(signupPreference.id)
                .for('update');
            // Accounts before people, the order in which a live update locks them
            const accounts = yield* db
                .select()
                .from(telegramAccount)
                .where(sql`${telegramAccount.personId} in ${mergedInto(personId)}`)
                .for('update');
            const people = yield* db
                .select({ id: person.id, displayName: person.displayName })
                .from(person)
                .where(sql`${person.id} in ${mergedInto(personId)}`);
            const personIds = people.map(({ id }) => id);
            yield* db
                .update(membership)
                .set({ status: MembershipStatusEnum.LEFT, leftAt: sql`coalesce(${membership.leftAt}, now())` })
                .where(and(inArray(membership.personId, personIds), ne(membership.status, MembershipStatusEnum.REMOVED)));
            yield* db.delete(signupPreference).where(inArray(signupPreference.personId, personIds));
            yield* erasureRepository.stopPublishing(communityId);
            yield* gamePostService.markStale(
                sql`${gamePost.sessionId} in (select game.id from scheduling.session game where game.community_id = ${communityId}::uuid
                    or game.community_id in (select community_id from org.membership where person_id = any(${sql.param(personIds)}::uuid[])))`,
                GamePostKindEnum.RECORD
            );
            yield* gamePostService.invalidateNames(personIds, 'all');
            const tgUserIds = accounts.map(({ tgUserId }) => tgUserId);
            const usernames = accounts.flatMap(({ username }) => (isNotEmptyString(username) ? [username] : []));
            const fullNames = accounts.map(({ firstName, lastName }) =>
                [firstName, lastName].filter(part => isNotEmptyString(part)).join(' ')
            );
            const handles = usernames.map(username => ({
                communityId,
                personId,
                alias: username,
                aliasNorm: normalizeAlias(username),
                resolution: AliasResolutionEnum.GUEST
            }));

            if (!isEmptyArray(handles)) {
                yield* db.insert(personAlias).values(handles).onConflictDoNothing();
            }

            const nicknames = yield* erasureRepository.ownNicknames(personIds);

            for (const nickname of nicknames) {
                yield* erasureRepository.maskNickname(nickname);
            }

            const anonymizedAt = yield* DateTime.nowAsDate;
            yield* db
                .update(person)
                .set({ displayName: erasedName, birthDate: null, preferredLocale: null, anonymizedAt })
                .where(inArray(person.id, personIds));
            yield* db
                .update(telegramAccount)
                .set({ username: null, firstName: erasedName, lastName: null, languageCode: null })
                .where(inArray(telegramAccount.personId, personIds));
            yield* nicknameMaskService.scrubEntries(communityId);
            const guestNames = yield* erasureRepository.eraseGuests(personIds);
            const names = [...people.map(({ displayName }) => displayName), ...fullNames];
            const authors = yield* erasureRepository.eraseAuthors(personIds, tgUserIds, names);
            const texts = yield* erasureRepository.eraseTexts(personIds, tgUserIds, [
                ...names,
                ...guestNames,
                ...usernames,
                ...authors,
                ...nicknames.map(({ alias }) => alias)
            ]);
            yield* db.delete(signupNotice).where(inArray(signupNotice.personId, personIds));
            yield* db.delete(homeColour).where(inArray(homeColour.personId, personIds));
            yield* db.delete(roleGrant).where(inArray(roleGrant.personId, personIds));
            const erased = {
                people: people.length,
                accounts: accounts.length,
                nicknames: nicknames.length,
                authors: authors.length,
                ...texts
            };
            yield* auditService.record({
                communityId,
                actorPersonId: null,
                action: 'person.erase',
                entityType: 'person',
                entityId: personId,
                diff: erased
            });

            return erased;
        });

        const erase = Effect.fn('ErasureService.erase')(function* (erasure: Erasure) {
            return yield* db.withCommunityLock({ id: erasure.communityId }, eraseInLock(erasure));
        });

        // The preview does the whole work and rolls it back
        const preview = Effect.fn('ErasureService.preview')(function* (erasure: Erasure) {
            return yield* db
                .withCommunityLock(
                    { id: erasure.communityId },
                    eraseInLock(erasure).pipe(Effect.flatMap(counts => Effect.fail(ErasePreviewError.make({ counts }))))
                )
                .pipe(Effect.catchTag('ErasePreviewError', ({ counts }) => Effect.succeed(counts)));
        });

        return { erase, preview };
    })
}) {
    static readonly layer = Layer.effect(ErasureService, ErasureService.make).pipe(Layer.provide(ErasureRepository.layer));
}
