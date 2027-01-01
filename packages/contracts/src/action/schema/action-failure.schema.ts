import * as Schema from 'effect/Schema';

import { SessionIdSchema } from '../../session/schema/session.id-schema.ts';

const poll = [
    'forward_uncertain',
    'no_open_poll',
    'poll_already_in_chat',
    'poll_empty',
    'poll_not_closed',
    'poll_left_open',
    'poll_open',
    'poll_template_invalid',
    'poll_unsaved_closed',
    'poll_unsaved_open',
    'votes_uncounted',
    'votes_unseen'
] as const;
const game = [
    'entry_not_found',
    'entry_not_linked',
    'game_not_started',
    'game_over',
    'host_not_playing',
    'lineup_changed',
    'lock_timeout',
    'no_such_time',
    'no_teams',
    'not_a_player',
    'not_deletable',
    'place_gone',
    'publish_busy',
    'record_closed',
    'record_full',
    'records_conflict',
    'same_lineup',
    'session_not_found',
    'squad_changed',
    'team_not_found',
    'teams_unsaved',
    'time_passed',
    'venue_exists',
    'venue_not_found',
    'venue_unused'
] as const;
const identity = [
    'name_empty',
    'nickname_not_found',
    'nickname_periods',
    'nickname_rejected',
    'nickname_shared',
    'other_period',
    'person_not_found'
] as const;
const approval = [
    'approver_merge',
    'approver_unreachable',
    'chat_not_linked',
    'group_off',
    'message_gone',
    'no_group',
    'no_approver',
    'not_admin',
    'not_approved',
    'preview_changed',
    'result_recorded',
    'result_uncertain',
    'telegram_refused',
    'unexpected'
] as const;

export const ActionFailureSchema = Schema.Union([
    Schema.Struct({ code: Schema.Literals([...poll, ...game, ...identity, ...approval]) }),
    Schema.Struct({ code: Schema.Literal('answer_too_long'), limit: Schema.Int }),
    Schema.Struct({ code: Schema.Literal('draft_unreadable'), sessionId: SessionIdSchema, version: Schema.Int }),
    Schema.Struct({ code: Schema.Literal('game_exists'), sessionId: SessionIdSchema }),
    Schema.Struct({ code: Schema.Literal('notice_missed'), chats: Schema.String, sent: Schema.String }),
    Schema.Struct({ code: Schema.Literal('poll_too_long'), count: Schema.Int, limit: Schema.Int })
]);
