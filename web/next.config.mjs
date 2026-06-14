/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The convert API spawns the engine CLI; keep server actions/file ops unbundled.
  experimental: { serverComponentsExternalPackages: [] },
};
export default nextConfig;
