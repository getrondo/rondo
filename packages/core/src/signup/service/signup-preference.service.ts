import { isDefined } from '@rnw-community/shared';
import { MembershipStatusEnum, SessionStatusEnum, SportEnum, VenueKindEnum, type CommunityIdType } from '@rondo/contracts';
import { DbService, activity, session, community, membership, person, signupPreference as preference, telegramAccount } from '@rondo/db';
import { and, asc, eq, isNull, inArray, gt, sql, type SQL } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { addDays } from '../../@generic/util/add-days.util.ts';
import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';
import { isUsualDay } from '../../community/util/is-usual-day.util.ts';
import { personLocale } from '../../person/util/person-locale.util.ts';
import { footballSession } from '../../session/constant/football-session.constant.ts';
import { patternDays } from '../../suggestion/constant/pattern-days.constant.ts';
import { GameHistoryService } from '../../suggestion/service/game-history.service.ts';
import { patternOf } from '../../suggestion/util/pattern-of.util.ts';
import { usualWeekdays } from '../../suggestion/util/usual-weekdays.util.ts';
import { helperDay } from '../constant/helper-day.constant.ts';

const ownedBy = ({ communityId, personId }: Pick<typeof preference.$inferSelect, 'communityId' | 'personId'>) =>
    and(eq(preference.communityId, communityId), eq(preference.personId, personId));
const active = and(eq(membership.status, MembershipStatusEnum.ACTIVE), isNull(person.anonymizedAt), isNull(person.mergedIntoPersonId));

export class SignupPreferenceService extends Context.Service<SignupPreferenceService>()('@rondo/core/SignupPreferenceService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const history = yield* GameHistoryService;
        const settings = yield* GroupSettingsService;

        const activeGames = [SessionStatusEnum.OPEN, SessionStatusEnum.FULL, SessionStatusEnum.LOCKED];
        const football = db.select({ id: activity.communityId }).from(activity).where(eq(activity.sport, SportEnum.FOOTBALL));
        const contacts = db
            .select({
                tgUserId: telegramAccount.tgUserId,
                preferredLocale: person.preferredLocale,
                allowMemories: person.allowMemories,
                languageCode: telegramAccount.languageCode,
                personId: membership.personId,
                communityId: membership.communityId,
                name: community.name,
                timezone: community.timezone,
                language: community.defaultLocale,
                yes: sql<string | null>`${community.settings} -> 'poll' -> 'answers' ->> 0`.as('yes'),
                no: sql<string | null>`${community.settings} -> 'poll' -> 'answers' ->> 1`.as('no')
            })
            .from(telegramAccount)
            .innerJoin(person, eq(person.id, telegramAccount.personId))
            .innerJoin(membership, eq(membership.personId, person.id))
            .innerJoin(community, and(eq(community.id, membership.communityId), inArray(community.id, football)))
            .where(active)
            .as('contact');
        const memberships = (tgUserId: bigint, communityId?: CommunityIdType) =>
            db
                .select()
                .from(contacts)
                .where(and(eq(contacts.tgUserId, tgUserId), ...(isDefined(communityId) ? [eq(contacts.communityId, communityId)] : [])))
                .orderBy(contacts.name, contacts.communityId);

        const choices = Effect.fn('SignupPreferenceService.choices')(function* (tgUserId: bigint, selected?: CommunityIdType | null) {
            const now = yield* DateTime.nowAsDate;
            const groups = yield* memberships(tgUserId);
            const ids = groups.map(group => group.communityId);
            const next = db
                .select({ id: session.communityId })
                .from(session)
                .innerJoin(activity, footballSession)
                .where(and(gt(session.startsAt, now), inArray(session.status, activeGames), inArray(session.communityId, ids)))
                .orderBy(asc(session.startsAt))
                .limit(1);
            const [upcoming] = !isDefined(selected) && groups.length > 1 ? yield* next : [];
            const group = groups.find(item => item.communityId === (selected ?? upcoming?.id)) ?? groups[0];
            if (!isDefined(group)) {
                return null;
            }
            const { communityId, name, timezone } = group;
            const today = instantToLocalDate(now, timezone);
            const games = yield* history.football(communityId, addDays(today, -patternDays), [VenueKindEnum.TRAINING]);
            const known = yield* settings.knownChatsOf(communityId);
            const enabled = yield* db.select({ day: preference.weekday }).from(preference).where(ownedBy(group));
            const days = new Set([...usualWeekdays(patternOf(games, today), today), ...enabled.map(item => item.day)]);
            const weekdays = [0, 1, 2, 3, 4, 5, 6].filter(day => days.has(day) || known.some(chat => isUsualDay(chat, day)));
            const switches = [...weekdays, helperDay].map(day => ({ day, enabled: enabled.some(item => item.day === day) }));
            return { communityId, name, switches, allowMemories: group.allowMemories, others: groups.filter(item => item !== group) };
        });

        const set = Effect.fn('SignupPreferenceService.set')(function* (
            tgUserId: bigint,
            tap: { readonly communityId: CommunityIdType; readonly day: number; readonly enabled: boolean }
        ) {
            const { communityId, day: weekday, enabled } = tap;
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [contact] = yield* memberships(tgUserId, communityId);
                    if (!isDefined(contact)) {
                        return false;
                    }
                    yield* db
                        .select({ id: preference.id })
                        .from(preference)
                        .where(and(ownedBy(contact), eq(preference.weekday, weekday)))
                        .for('update');
                    const [current] = yield* memberships(tgUserId, communityId).for('share');
                    if (!isDefined(current)) {
                        return false;
                    }
                    const { personId } = current;
                    if (enabled) {
                        const enabledAt = yield* DateTime.nowAsDate;
                        yield* db.insert(preference).values({ tgUserId, communityId, personId, weekday, enabledAt }).onConflictDoNothing();
                    } else {
                        yield* db.delete(preference).where(and(ownedBy(current), eq(preference.weekday, weekday)));
                    }
                    return true;
                })
            );
        });

        const recipientFields = {
            communityName: contacts.name,
            preferredLocale: contacts.preferredLocale,
            languageCode: contacts.languageCode,
            language: contacts.language,
            yes: contacts.yes
        };
        const recipients = Effect.fn('SignupPreferenceService.recipients')(function* (filter: SQL | undefined, lock = true) {
            // A merge can move a locked preference while we wait. Read contacts from a fresh snapshot after locking.
            const locked = lock
                ? yield* db.select({ id: preference.id }).from(preference).where(filter).orderBy(preference.id).for('update')
                : null;
            const rows = yield* db
                .select({ preferenceId: preference.id, personId: contacts.personId, tgUserId: contacts.tgUserId, ...recipientFields })
                .from(preference)
                .innerJoin(
                    contacts,
                    and(
                        eq(contacts.personId, preference.personId),
                        eq(contacts.communityId, preference.communityId),
                        eq(contacts.tgUserId, preference.tgUserId)
                    )
                )
                .where(
                    isDefined(locked)
                        ? and(
                              filter,
                              inArray(
                                  preference.id,
                                  locked.map(row => row.id)
                              )
                          )
                        : filter
                )
                .orderBy(asc(preference.id));
            return rows.map(({ preferredLocale, languageCode, ...row }) => ({
                ...row,
                locale: personLocale(preferredLocale, languageCode)
            }));
        });

        const member = Effect.fn('SignupPreferenceService.member')(function* (tgUserId: bigint, communityId?: CommunityIdType) {
            const [group] = yield* memberships(tgUserId, communityId).limit(1);
            return group;
        });

        return { choices, set, recipients, member };
    })
}) {
    static readonly layer = Layer.effect(SignupPreferenceService, SignupPreferenceService.make);
}
