import type { NextConfig } from "next";

// one id per deploy: a phone still running an older copy finds out and reloads (owner 09-12-2026: "app is stuck, not responding to clicks")
// set once here: the build runs this file in several workers, which inherit the value (a fresh Date.now() each would differ)
process.env.PEARL_BUILD ||= process.env.VERCEL_GIT_COMMIT_SHA || `local-${Date.now()}`;
const BUILD = process.env.PEARL_BUILD;

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: BUILD },
};

export default nextConfig;
