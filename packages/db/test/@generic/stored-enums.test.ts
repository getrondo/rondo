import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { match } from '../../src/game/table/match.table.ts';
import {
    activity,
    aliasLink,
    assistantMessage,
    attendance,
    auditLog,
    community,
    competition,
    fixture,
    gamePost,
    gameRules,
    importedPoll,
    ingestRun,
    lineupEntry,
    membership,
    messageRef,
    pendingAction,
    personAlias,
    playerProfile,
    priceRule,
    ratingEvent,
    roleGrant,
    session,
    signup,
    signupEvent,
    sourceRef,
    teamMember,
    telegramChat,
    venue
} from '../../src/index.ts';
import { account } from '../../src/ledger/table/account.table.ts';
import { ledgerTxn } from '../../src/ledger/table/ledger-txn.table.ts';
import { booking } from '../../src/venue/table/booking.table.ts';
import { field } from '../../src/venue/table/field.table.ts';

it.effect('preserves the released labels and order of all 46 PostgreSQL enums', () =>
    Effect.sync(() => {
        expect(account.kind.enumValues).toStrictEqual([
            'player_receivable',
            'cash_box',
            'organizer_bank',
            'venue_payable',
            'income',
            'expense',
            'prize_fund'
        ]);
        expect(auditLog.actorKind.enumValues).toStrictEqual(['user', 'bot', 'system']);
        expect(personAlias.kind.enumValues).toStrictEqual(['nickname', 'first_name', 'full_name', 'placeholder', 'self']);
        expect(aliasLink.method.enumValues).toStrictEqual(['admin', 'owner_list']);
        expect(aliasLink.status.enumValues).toStrictEqual(['approved', 'rejected']);
        expect(personAlias.resolution.enumValues).toStrictEqual(['unresolved', 'suggested', 'confirmed', 'guest', 'ignored', 'vote']);
        expect(teamMember.assignedBy.enumValues).toStrictEqual(['organizer', 'balancer', 'captain_pick', 'import']);
        expect(assistantMessage.role.enumValues).toStrictEqual(['user', 'assistant']);
        expect(attendance.outcome.enumValues).toStrictEqual(['attended', 'no_show', 'late', 'left_early', 'excused']);
        expect(booking.status.enumValues).toStrictEqual(['held', 'confirmed', 'released']);
        expect(session.cancelReason.enumValues).toStrictEqual(['weather', 'low_turnout', 'venue', 'holiday', 'organizer', 'other']);
        expect(telegramChat.kind.enumValues).toStrictEqual(['group', 'supergroup', 'channel', 'private']);
        expect(telegramChat.purpose.enumValues).toStrictEqual(['main', 'activity', 'squad', 'staff', 'other']);
        expect(competition.kind.enumValues).toStrictEqual(['league', 'cup', 'tournament', 'friendly']);
        expect(gameRules.winRule.enumValues).toStrictEqual(['winner_stays', 'two_in_a_row', 'three_in_a_row', 'round_robin']);
        expect(gameRules.drawRule.enumValues).toStrictEqual([
            'players_decide',
            'until_loss',
            'second_draw_leaves',
            'longest_leaves',
            'penalties',
            'both_leave'
        ]);
        expect(lineupEntry.resolvedBy.enumValues).toStrictEqual(['account', 'handle', 'alias', 'vote', 'manual', 'guest']);
        expect(fixture.status.enumValues).toStrictEqual(['scheduled', 'played', 'postponed', 'forfeit', 'cancelled']);
        expect(playerProfile.preferredFoot.enumValues).toStrictEqual(['left', 'right', 'both']);
        expect(gamePost.kind.enumValues).toStrictEqual(['record', 'list']);
        expect(importedPoll.kind.enumValues).toStrictEqual(['participation', 'reserve', 'other']);
        expect(ingestRun.source.enumValues).toStrictEqual(['telegram_html', 'telegram_json']);
        expect(gamePost.status.enumValues).toStrictEqual(['claimed', 'sent', 'uncertain', 'refused']);
        expect(community.defaultLocale.enumValues).toStrictEqual(['uk', 'ru', 'en', 'de']);
        expect(match.stage.enumValues).toStrictEqual([
            'rotation',
            'round_robin',
            'group',
            'quarter_final',
            'semi_final',
            'final',
            'friendly'
        ]);
        expect(membership.status.enumValues).toStrictEqual(['active', 'left', 'removed']);
        expect(messageRef.purpose.enumValues).toStrictEqual(['game_card', 'lineup', 'announcement', 'reminder', 'poll']);
        expect(pendingAction.status.enumValues).toStrictEqual(['proposed', 'confirmed', 'rejected', 'expired', 'failed']);
        expect(playerProfile.positions.enumValues).toStrictEqual(['gk', 'def', 'mid', 'fwd', 'any']);
        expect(priceRule.appliesTo.enumValues).toStrictEqual(['field', 'gk', 'guest', 'hall_of_fame']);
        expect(priceRule.scope.enumValues).toStrictEqual(['community', 'activity', 'series', 'venue', 'session']);
        expect(ratingEvent.model.enumValues).toStrictEqual(['openskill_pl', 'organizer_seed']);
        expect(fixture.source.enumValues).toStrictEqual(['bot', 'import', 'manual']);
        expect(roleGrant.role.enumValues).toStrictEqual(['owner', 'organizer', 'helper', 'scorekeeper', 'manager']);
        expect(roleGrant.scopeType.enumValues).toStrictEqual(['community', 'activity', 'squad', 'session']);
        expect(session.kind.enumValues).toStrictEqual(['casual', 'training', 'tournament', 'event']);
        expect(session.reviewReason.enumValues).toStrictEqual(['unclear_cancellation']);
        expect(session.status.enumValues).toStrictEqual(['draft', 'open', 'full', 'locked', 'played', 'cancelled', 'moved']);
        expect(signup.priority.enumValues).toStrictEqual(['normal', 'held', 'reserve_bonus']);
        expect(signup.role.enumValues).toStrictEqual(['field', 'gk']);
        expect(signupEvent.fromStatus.enumValues).toStrictEqual(['in', 'maybe', 'out', 'waitlisted', 'offered']);
        expect(sourceRef.kind.enumValues).toStrictEqual(['poll', 'lineup', 'cancel', 'result', 'price', 'service', 'message']);
        expect(activity.sport.enumValues).toStrictEqual([
            'football',
            'futsal',
            'basketball',
            'volleyball',
            'beach_volleyball',
            'table_tennis',
            'boxing',
            'other'
        ]);
        expect(field.surface.enumValues).toStrictEqual(['artificial_turf', 'grass', 'parquet', 'sand', 'hall_turf', 'asphalt', 'other']);
        expect(ledgerTxn.kind.enumValues).toStrictEqual([
            'session_fee',
            'late_cancel_fee',
            'no_show_fee',
            'payment',
            'venue_cost',
            'event_split',
            'prize',
            'adjustment'
        ]);
        expect(venue.kind.enumValues).toStrictEqual(['training', 'league', 'tournament', 'social']);
        expect(venue.status.enumValues).toStrictEqual(['active', 'inactive']);
    })
);
