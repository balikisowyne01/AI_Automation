/** @type {import('next').NextConfig} */
const externalBackend = (process.env.FASTAPI_BACKEND_URL || "").replace(
  /\/$/,
  ""
);

const nextConfig = {
  serverExternalPackages: ["pg"],
  async rewrites() {
    // Only proxy to an external FastAPI backend when explicitly configured with a non-private URL.
    // Otherwise Next.js App Router API routes (/app/api/v1/*) handle all backend endpoints natively on Vercel & locally.
    if (
      externalBackend &&
      !externalBackend.includes("127.0.0.1") &&
      !externalBackend.includes("localhost")
    ) {
      return [
        {
          source: "/api/:path*",
          destination: `${externalBackend}/api/:path*`,
        },
        {
          source: "/health",
          destination: `${externalBackend}/health`,
        },
      ];
    }
    return [];
  },
};

export default nextConfig;
