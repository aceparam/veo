# Veo

A website and its companion mobile app. The repository is at day zero: the
working agreements are in place, and the technology stack has not been chosen
yet.

## How this repository works

Work is spec-driven with [OpenSpec](https://github.com/Fission-AI/OpenSpec)
and built with [Claude Code](https://claude.com/claude-code).

- `CLAUDE.md` holds the project instructions Claude reads in every session.
- `.claude/agents/` holds nine specialist personas: developer, architect, CTO,
  CEO, security engineer, privacy specialist, performance engineer, legal
  counsel and compliance officer. `CLAUDE.md` says when each is consulted.
- `openspec/specs/` describes how the product behaves today.
- `openspec/changes/` holds planned changes, each with a proposal, spec
  deltas, a design and tasks.
- `openspec/config.yaml` holds the project rules applied to every change.
- `.agents/skills/` holds the OpenSpec skills, linked into `.claude/skills/`.

## Getting started

Install the OpenSpec CLI (Node 22.20 or later):

```bash
npm install -g @fission-ai/openspec
```

Then, in Claude Code, describe what you want to build:

```
/openspec-propose choose the technology stack and repository layout
```

Review the plan it writes under `openspec/changes/`, then build it with
`/openspec-apply-change` and finish with `/openspec-archive-change`.

The legal counsel and compliance officer personas spot issues for the team to
consider. They are not a substitute for a qualified lawyer or auditor.
