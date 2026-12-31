import type { CommunitySettingsSchema } from '@rondo/contracts';

export const testConfig: typeof CommunitySettingsSchema.fields.ingest.schema.Type = {
    slug: 'test-fc',
    name: 'Test FC',
    timeZone: 'Europe/Vienna',
    organizers: ['Org'],
    selfAliases: ['Я'],
    venues: [
        { key: 'north', name: 'North Arena', kind: 'training', district: 21, patterns: ['north', 'норд'] },
        { key: 'park', name: 'Park Field', kind: 'training', patterns: ['park', 'парк'] }
    ],
    teamColors: [
        { emoji: '🟢', name: 'green' },
        { emoji: '🔵', name: 'blue' },
        { emoji: '🔴', name: 'red' }
    ],
    squads: [
        { name: 'TFC-2', patterns: ['^tfc\\s?-?\\s?2$'], contextPatterns: ['5\\s*лиг'] },
        { name: 'TFC', patterns: ['^tfc$'], contextPatterns: [] }
    ]
};
