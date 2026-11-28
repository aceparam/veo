# Veo

Veo is a product delivered as a website and a companion mobile app. The two
surfaces are one product: a feature is not done until it is specified, built
and checked on every surface it applies to.

## Current state

This repository is at day zero. There is no application code and no technology
stack has been chosen: no framework, no backend, no hosting, no mobile approach
(native or cross-platform). Do not assume one. The first change through
OpenSpec should establish the stack and repository layout, with the `architect`
and `cto` personas advising. Once that lands, record the build, test, lint and
run commands in the "Commands" section at the bottom of this file.

Target markets, the kinds of personal data handled, and the monetization model
are also undecided. The privacy, legal and compliance personas depend on those
answers, so ask the user rather than guessing when a question turns on them.

## How work happens: OpenSpec

This repo is spec-driven. `openspec/specs/` describes how the product behaves
today, and `openspec/changes/<name>/` holds one planned change (proposal, spec
deltas, design, tasks). Archiving a finished change merges its deltas into the
specs.

Anything that adds or alters product behavior goes through a change:

1. `/openspec-explore` to think an idea through (optional).
2. `/openspec-propose` to write the proposal, spec deltas, design and tasks.
3. Persona review of the plan (see below), then the user approves it.
4. `/openspec-apply-change` to implement the tasks.
5. `/openspec-archive-change` once it is built and checked.

Typo fixes, formatting, refactors with no behavior change, and routine
dependency bumps do not need a change.

The skills call the `openspec` CLI, which needs Node 22.20 or later. If it is
not on the PATH, install it with `npm install -g @fission-ai/openspec`. Useful
commands: `openspec list`, `openspec status --change "<name>"`,
`openspec show "<name>"`, `openspec validate --all --strict`.

Every requirement in a spec says which surface it applies to (web, mobile, or
both). Where behavior legitimately differs between surfaces, the spec says how.

## Personas

Nine subagents live in `.claude/agents/`. Each brings one professional
perspective. They exist because a single pass tends to optimize for shipping
and miss what a specialist would catch. Delegate to them with the Agent tool
and brief them fully: they start with no knowledge of the conversation, so name
the change, the files to read, and the specific question.

| Persona | Bring it in when |
|---|---|
| `ceo` | Deciding whether something is worth building, what to cut, what comes first, how it serves users and the business. |
| `cto` | Choosing technology, build versus buy, sequencing, cost, operational risk, technical debt trade-offs. |
| `architect` | Designing a change: system boundaries, data model, API contracts, what web and mobile share. |
| `developer` | Implementing tasks from an approved change. The only persona that edits application code. |
| `security-engineer` | Authentication, sessions, payments, file uploads, secrets, new endpoints, new dependencies, anything reachable by an attacker. |
| `privacy-specialist` | Collecting, storing, sharing or deleting personal data; analytics and tracking; third-party SDKs; app store privacy declarations. |
| `performance-engineer` | Critical user paths, page load, app start-up, lists and media, bundle size, API latency, database queries. |
| `legal-counsel` | Terms and policies, licences of dependencies and assets, user-generated content, marketing claims, app store rules, contracts with vendors. |
| `compliance-officer` | Obligations from regulation or standards: data protection law, accessibility, payments, children's data, retention, audit evidence. |

Typical sequence for a change: `ceo` and `cto` on the proposal; `architect` on
the design; whichever of security, privacy, performance, legal and compliance
the change touches; `developer` to build; security and performance again on the
finished diff when the change is in their territory. Run independent reviews in
parallel. Skip personas a change plainly does not touch: a copy tweak does not
need nine reviews.

Record what the personas said in the change's `design.md` under a `## Review`
heading: who reviewed, what they raised, and what was decided about each point.
An unresolved blocker stays visible there until the user resolves it.

The personas advise and the user decides. When two personas disagree, present
both positions and the trade-off to the user instead of picking a winner
silently.

The `legal-counsel` and `compliance-officer` personas spot issues and explain
them. They are not a substitute for a qualified lawyer or auditor, and their
output is not legal advice. Anything they mark as needing professional review
should reach a human professional before launch.

## Conventions

- Secrets, keys and credentials never go in the repository. Use environment
  configuration and commit an example file with placeholder values.
- Collect the least personal data a feature needs, and say in the spec what is
  collected and why.
- Accessibility is part of done on both surfaces, not a later pass.
- Report what was actually verified. If a test was not run or a check was
  skipped, say so.

## Commands

Not yet defined. Fill this in when the stack is chosen.
