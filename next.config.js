const isExport = process.env.NEXT_EXPORT === 'true';

const defaultAllowedOrigins = [
  '192.168.31.96',
  '192.168.31.96:3001',
  'detached-manned-shining.ngrok-free.dev',
  '140.245.253.187.nip.io',
  '*.nip.io',
  '140.245.253.187',
];

const envAllowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
  : defaultAllowedOrigins;

const nextConfig = {
  ...(isExport ? { output: 'export' } : {}),
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ['pg', '@node-rs/argon2', 'bcrypt'],
  typescript: {
    ignoreBuildErrors: true,
  },
  allowedDevOrigins: envAllowedOrigins,
  experimental: {
    serverActions: {
      allowedOrigins: envAllowedOrigins,
    },
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Access-Control-Allow-Origin',
            value: '*',
          },
          {
            key: 'Access-Control-Allow-Methods',
            value: 'GET,OPTIONS,PATCH,DELETE,POST,PUT',
          },
          {
            key: 'Access-Control-Allow-Headers',
            value: 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization',
          },
          {
            key: 'Access-Control-Allow-Credentials',
            value: 'true',
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
