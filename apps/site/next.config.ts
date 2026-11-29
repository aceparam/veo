import type { NextConfig } from 'next';

const config: NextConfig = {
  // Do not advertise the framework in a response header.
  poweredByHeader: false,
  // `next dev` would otherwise write an AGENTS.md into this directory whenever
  // it detects an AI coding agent. Instructions for agents in this repository
  // are written by the team, in the root CLAUDE.md.
  agentRules: false,
};

export default config;
