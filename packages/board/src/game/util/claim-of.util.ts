import type { EntryBodySchema } from '@rondo/contracts';

// What an entry says, and about what. Two people who say the same about the same thing agree
export const claimOf = (body: typeof EntryBodySchema.Type): { readonly key: string; readonly value: string } | null => {
    switch (body.kind) {
        case 'winner': {
            return { key: 'winner', value: String(body.team) };
        }
        case 'total': {
            return { key: `total:${body.playerId}`, value: String(body.goals) };
        }
        case 'credit': {
            return { key: `credit:${body.goalId}`, value: JSON.stringify([body.scorerId, body.assistId]) };
        }
        case 'outcome': {
            return { key: `score:${body.matchId}`, value: String(body.winner) };
        }
        case 'score': {
            return { key: `score:${body.matchId}`, value: JSON.stringify(body.goals) };
        }
        case 'reopen': {
            return { key: `score:${body.matchId}`, value: 'open' };
        }
        case 'leaves': {
            return { key: `leaves:${body.matchId}`, value: String(body.team) };
        }
        case 'remove': {
            return { key: `remove:${body.targetId}`, value: 'removed' };
        }
        case 'goal':
        case 'decline': {
            return null;
        }
        default: {
            return body satisfies never;
        }
    }
};
