import type { CommunitySettingsSchema } from '@rondo/contracts';

export const seedConfig = (slug: string): typeof CommunitySettingsSchema.fields.ingest.schema.Type => ({
    slug,
    name: `${slug} FC`,
    timeZone: 'Europe/Vienna',
    organizers: ['Org'],
    selfAliases: ['Я'],
    venues: [
        { key: 'north', name: 'North Arena', kind: 'training', patterns: ['north', 'норд'] },
        { key: 'park', name: 'Park Field', kind: 'training', patterns: ['park', 'парк'] }
    ],
    teamColors: [
        { emoji: '🟢', name: 'a-green' },
        { emoji: '🔵', name: 'b-blue' }
    ],
    squads: []
});
