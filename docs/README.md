# Knowledge Hub documentation

[English](README.md) · [繁體中文](README.zh-TW.md) · [Knowledge Hub](../README.md)

## Choose a guide

- [Getting started](getting-started.md) — Install locally and explore the sample wiki.
- [Compare tools and migrate](comparison.md) — Choose a workflow and bring notes from Markdown, Obsidian, Notion or another wiki.
- [Features](features.md) — Explore editing, linking, sharing and export limits.
- [AI agents and CLI](task-export-setup.md) — Connect Codex, Claude Code or OpenCode and review a proposal.
- [Configuration](configuration.md) — Find the settings for your installation and check import limits.
- [Deployment](deployment.md) — Choose private single-operator Compose or a provider that verifies each user.
- [Compose operations](operations/self-hosting.md) — Check capacity, back up, rehearse a restore and upgrade.
- [Vercel and Layerbase](operations/vercel-layerbase.md) — Check the database plan and test sign-in before opening access.
- [Troubleshooting](troubleshooting.md) — Diagnose startup, import and indexing problems.
- [Architecture](architecture.md) — Understand the data model and module boundaries.
- [Development and testing](../CONTRIBUTING.md) — Run tests and submit a change.

For installation questions, [send feedback](https://github.com/mike840609/knowledge-hub/issues/new?template=feedback.yml) with your setup and the step that failed. [Report security issues privately](../SECURITY.md).

## Operations and design records

English is the primary documentation language. Each project Markdown guide links to its Traditional Chinese companion (`*.zh-TW.md`). Some originally English historical documents keep their full English technical text beneath a Chinese reading guide; those companions say so explicitly. Historical records preserve the technical context of their original date; consult the current canonical documents for present behavior.

- [Operations guides](operations/) — database upgrades, deployment and index maintenance. The app now supports personal My Space workspaces only. Older Team rollout instructions are historical.
- [Design specifications](superpowers/specs/) and [implementation plans](superpowers/plans/) — behavior contracts and design decisions
- [Verification records](superpowers/verification/) — testing and inspection evidence for individual features
- [Phase roadmap](superpowers/roadmaps/2026-09-10-knowledge-hub-phase-roadmap.md), [action model](superpowers/specs/2026-09-21-action-model-spec.md), [keyboard shortcuts](superpowers/specs/2026-09-24-keyboard-shortcuts-design.md), [row keyboard actions](superpowers/specs/2026-10-02-row-keyboard-actions-design.md), and the undated [frontend design language](superpowers/specs/frontend-design-language.md), updated in place
- [Current canonical documents](development/maintainers.md#current-canonical-documents) — the design spec and plan that define each area's current behavior

Historical designs and roadmaps preserve development context and may describe features that are unimplemented or have since changed. Current source code and tests define shipped behavior; the [feature reference](features.md) provides an overview for users.
