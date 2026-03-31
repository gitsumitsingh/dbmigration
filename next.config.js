/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['pg', 'mssql', 'bullmq', 'redis'],
  webpack: (config, { isServer }) => {
    // Handle node modules in browser
    if (!isServer) {
      config.externals.push({
        'utf-8-validate': 'commonjs utf-8-validate',
        'bufferutil': 'commonjs bufferutil',
        'pg': 'commonjs pg',
        'mssql': 'commonjs mssql', 
        'bullmq': 'commonjs bullmq',
        'redis': 'commonjs redis'
      });
    }
    
    return config;
  },
  // Use Babel instead of SWC
  compiler: {
    styledComponents: true,
  },
  transpilePackages: ['@next/swc-loader'],
};

module.exports = nextConfig;