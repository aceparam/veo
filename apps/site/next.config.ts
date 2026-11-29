import type { NextConfig } from 'next';

// Two optional build settings, both for publishing the site as plain files on
// a static host (see "Preview on a static host" in README.md). Neither is
// needed to develop, test or run the site normally.
//
// SITE_BASE_PATH: the path prefix the site is served under, such as "/name"
// when the host serves it at https://host/name/. Empty or unset means the
// root of the host.
const basePath = process.env.SITE_BASE_PATH ?? '';
if (basePath !== '' && !/^\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(basePath)) {
  throw new Error(
    `SITE_BASE_PATH must be empty or a path such as "/name", with a leading slash and no trailing slash. Received "${basePath}".`,
  );
}

// SITE_STATIC_EXPORT=1: write the site to out/ as plain files, with no server.
const staticExport = process.env.SITE_STATIC_EXPORT === '1';

const config: NextConfig = {
  // Do not advertise the framework in a response header.
  poweredByHeader: false,
  // `next dev` would otherwise write an AGENTS.md into this directory whenever
  // it detects an AI coding agent. Instructions for agents in this repository
  // are written by the team, in the root CLAUDE.md.
  agentRules: false,
  ...(basePath === '' ? {} : { basePath }),
  ...(staticExport ? { output: 'export' as const } : {}),
};

export default config;
