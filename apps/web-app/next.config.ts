import path from 'node:path';

import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
    experimental: { swcPlugins: [['@lingui/swc-plugin', {}]] },
    outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
    transpilePackages: ['@rondo/assistant', '@rondo/board', '@rondo/bot', '@rondo/core', '@rondo/db', '@rondo/telegram'],
    serverExternalPackages: ['pg'],
    rewrites: () => [
        { source: '/llms.txt', destination: '/llms' },
        { source: '/llms-full.txt', destination: '/llms-full' }
    ],
    poweredByHeader: false
};

export default nextConfig;
