// Mock window for SSR (needed by html-to-draftjs, draft-js, etc.)
if (typeof window === 'undefined') {
  global.window = {
    location: { protocol: 'https:', hostname: 'localhost', host: 'localhost', href: 'https://localhost/' },
  };
}

// Dead legacy game links that carry no game id. The id cannot be derived from
// the URL, so each slug is mapped explicitly (verified against the production
// database: the slug is `stripName` of the game's name, the id is its row).
export const LEGACY_GAME_SLUG_REDIRECTS = {
  'x-com-nova-krev': 393, // X-COM: Nová krev
};

// next-plugin-graphql@0.0.2 inlined: it is 8 lines of webpack config that add
// the graphql-tag loader for .graphql/.gql imports. Inlining it removes an
// unmaintained dependency from the critical build path.
/** @type {import('next').NextConfig} */
const nextConfig = {
  // graphql-tag loader for .graphql/.gql imports (inlined next-plugin-graphql)
  webpack(config, options) {
    if (!options.defaultLoaders) {
      throw new Error('This plugin is not compatible with Next.js versions below 5.0.0');
    }
    config.module.rules.push({
      test: /\.(graphql|gql)$/,
      include: [options.dir],
      exclude: /node_modules/,
      use: [{ loader: 'graphql-tag/loader' }],
    });
    return config;
  },

  reactStrictMode: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },

  // Phase 2 (security): the Image Optimization API (/_next/image) had an
  // unauthenticated RCE fixed only in Next >= 15.5.24 — Next 14 is EOL and
  // will never receive the fix. This app never uses next/image (plain <img>
  // everywhere; uploads are resized server-side by sharp), so the optimizer
  // brings zero value and pure risk. unoptimized:true disables the endpoint
  // entirely. When the Next 15 upgrade lands, revisit whether to re-enable
  // optimization for local /static/images assets.
  images: {
    unoptimized: true,
  },

  // Permanent redirects for legacy game URLs whose shape does not map onto the
  // game-detail rewrites below (they still arrive from old external links and
  // used to 404):
  //  - /larp/<slug>/sk/<id> — the Slovak-locale segment; the canonical URL is
  //    the Czech one /larp/<slug>/cs/<id> (only the id is authoritative).
  //  - /larp/<slug> — a bare slug without id, mapped via LEGACY_GAME_SLUG_REDIRECTS.
  async redirects() {
    return [
      {
        source: '/larp/:slug/sk/:id(\\d+)',
        destination: '/larp/:slug/cs/:id',
        statusCode: 301,
      },
      ...Object.entries(LEGACY_GAME_SLUG_REDIRECTS).map(([slug, id]) => ({
        source: `/larp/${slug}`,
        destination: `/larp/${slug}/cs/${id}`,
        statusCode: 301,
      })),
    ];
  },

  // Map old next-routes URL patterns to Next.js 14 file-system routing
  async rewrites() {
    return [
      // Root homepage
      { source: '/', destination: '/homepage' },

      // Legacy Java app URLs → new routes
      { source: '/hra.jsp', destination: '/gameDetail', has: [{ type: 'query', key: 'id' }] },
      { source: '/home', destination: '/' },

      // Game detail: /larp/:slug/cs/:id → /gameDetail?id=:id
      { source: '/larp/:slug/cs/:id', destination: '/gameDetail?id=:id' },

      // Legacy short game URL, without the language segment. Links of this shape
      // still come from Google, from social shares and from the old site, and they
      // used to 404 (347 requests / 140 distinct games in 14 days of access logs).
      { source: '/larp/:slug/:id(\\d+)', destination: '/gameDetail?id=:id' },

      // Uploaded images live in public/static/images, but the app (and the site
      // before it) links them as /images/... — without this the header logo, the
      // homepage and calendar logos, the default avatar and the favicon all 404.
      { source: '/images/:path*', destination: '/static/images/:path*' },

      // Browsers request /favicon.ico by default (465 hits in 14 days of access
      // logs, all 404); the HTML already points at /images/favicon.png.
      { source: '/favicon.ico', destination: '/static/images/favicon.png' },

      // Event detail: /event/:slug/:id → /eventDetail?id=:id
      { source: '/event/:slug/:id', destination: '/eventDetail?id=:id' },

      // Group detail: /group/:id → /groupDetail?id=:id
      { source: '/group/:id', destination: '/groupDetail?id=:id' },

      // Games ladder: /games/:ladderType → /games?ladderType=:ladderType
      { source: '/games/:ladderType', destination: '/games?ladderType=:ladderType' },

      // Profile variants (must be before generic /profile/:id)
      { source: '/profile/current', destination: '/profile?id=current' },
      { source: '/profile/settings', destination: '/profile?id=settings' },
      { source: '/profile/changePassword', destination: '/profile?id=changePassword' },

      // User profile: /profile/:id → /profile?id=:id
      { source: '/profile/:id', destination: '/profile?id=:id' },

      // Game edit: /gameEdit/:id → /gameEdit?id=:id
      { source: '/gameEdit/:id', destination: '/gameEdit?id=:id' },

      // Event edit: /eventEdit/:id → /eventEdit?id=:id
      { source: '/eventEdit/:id', destination: '/eventEdit?id=:id' },
    ];
  },
};

export default nextConfig;
