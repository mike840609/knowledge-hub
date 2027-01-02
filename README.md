<div align="center">

<h1>Knowledge Hub</h1>

**A self-hosted Markdown workspace for humans and AI agents.**

Write notes, connect ideas, and turn AI-generated documents into shared knowledge.

[![CI](https://img.shields.io/github/actions/workflow/status/mike840609/knowledge-hub/phase2-dev-gate.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/mike840609/knowledge-hub/actions/workflows/phase2-dev-gate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/mike840609/knowledge-hub?style=flat-square)](https://github.com/mike840609/knowledge-hub/releases/latest)
[![GitHub stars](https://img.shields.io/github/stars/mike840609/knowledge-hub?style=flat-square)](https://github.com/mike840609/knowledge-hub/stargazers)

**English** · [繁體中文](README.zh-TW.md)

[**Explore the demo ↗**](https://knowledge-hub-pied.vercel.app/sample-wiki/tour.html) · [**Try it live ↗**](https://knowledge-hub-pied.vercel.app/) · [Quick start](#quick-start) · [Documentation](docs/README.md)

The tour is open to everyone. In the live app, choose **Explore demo** for a 24-hour guest workspace or sign in with Google to keep your notes.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sources-dark.webp">
  <img src="docs/images/sources.webp" width="100%" alt="Knowledge maps to Notes, Agent to Agent Documents, and Sync Folder to Synced folders in the same sidebar">
</picture>

</div>

## Quick start

For a single operator with Docker Compose, [run the whole app in containers](docs/deployment.md#docker-compose). For local development, follow the steps below.

<a name="prerequisites"></a>

Use Node.js 24, Git, make and Docker Compose v2. The bootstrap command uses pnpm 12 when installed and falls back to npm.

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
make bootstrap
make dev
```

<a name="your-first-workflow"></a>

Open [My Space](http://127.0.0.1:3000/) and choose **Import folder → Try with a sample wiki**. Preview the changes and click **Apply** to explore linked notes.

**First-run checklist** (confirm your local install is ready):

- [ ] **My Space loads**: `http://127.0.0.1:3000/` opens with the default **Notes** source in the sidebar.
- [ ] **Create and save a test note**: add a note titled `Smoke test note` with a sample line (for example, `Local install verified.`), wait for the save indicator, then reload the page and confirm the text is still there.
- [ ] **Export Markdown**: download the test note as Markdown and verify the `.md` file opens with your sample text.

If any step fails, see [Troubleshooting](docs/troubleshooting.md).

[Full setup and alternatives without make](docs/getting-started.md)

> [!IMPORTANT]
> Local setup uses a demo identity. [Configure authentication](docs/deployment.md) before exposing a server.

## Highlights

- **Write and revise.** Use Notion-style slash commands, switch to Markdown source, or enter focus mode with optional paragraph highlighting and typewriter scrolling.
- **Add images.** [Paste a screenshot, drop a file or choose Insert image](docs/features.md#images-in-editable-notes) in either editor mode. The Hub stores images in MariaDB.
- **Connect your notes.** Type `[[` to link a document. Follow Obsidian-style backlinks or explore the graph to find a related idea.
- **Discuss a passage.** Send a revocable read-only link. When review writes are enabled, readers can discuss individual passages.
- **Keep your Markdown.** Import a folder, review changes before applying them and export notes as Markdown. Synced files stay read-only in the app.

## Screenshots

<a href="docs/images/note-links.png">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/note-connections-dark.webp">
    <img src="docs/images/note-connections.webp" width="100%" alt="One note. A network of ideas. The Links panel shows the local graph and four backlinks for Designing a better search.">
  </picture>
</a>

<details>
<summary>Watch a heading and a wikilink take shape (10-second GIF)</summary>

![Typing /h2, adding a heading and linking the Interview guide](docs/images/blocks-and-links.gif)

</details>

[Focus mode](public/sample-wiki/tour/focus.png) · [Workspace graph](public/sample-wiki/tour/graph.png) · [Mobile editor](public/sample-wiki/tour/phone.png) · [How the screenshots were made](docs/images/README.md)

## Knowledge Hub for AI agents

**Draft. Review. Refine. Repeat.**

Draft a Markdown proposal with [Claude Code, OpenCode or Codex](docs/task-export-setup.md), invite reviewers in Knowledge Hub, then ask your agent to apply their feedback locally.

<picture>
  <source media="(max-width: 640px)" srcset="docs/images/agent-review-cycle-mobile.webp">
  <img src="docs/images/agent-review-cycle.webp" width="100%" alt="Push a draft with /hub-push and share it with reviewers in the Hub. Read comments with /hub-feedback, revise locally with /hub-revise, then check the diff before pushing again.">
</picture>

Check the local diff before pushing again. Use `/hub-search` and `/hub-read` for context or `/hub-export` to save a task result. In Codex, use the same skill names with a dollar sign, such as `$hub-export`.

Bindings can read active documents and task results across My Space. Document writes are limited to **Agent Documents**. New comments require `KM_REVIEW_WRITES_ENABLED=true`.

## Documentation

<a name="content-ownership"></a><a name="current-limitations-and-future-direction"></a>

Knowledge Hub is under active development (v0.1.1). Search uses keywords, and exports leave out the files of synced folders. [Check current limits](docs/features.md#current-limitations-and-future-direction).

| Guide | What you can do |
| --- | --- |
| <a name="user-guide"></a>[Getting started](docs/getting-started.md) | Install locally and explore the sample wiki. |
| <a name="features"></a>[Features](docs/features.md) | Explore editing, linking, sharing and export limits. |
| <a name="configuration"></a>[Configuration](docs/configuration.md) | Set environment variables and import limits. |
| <a name="deployment"></a><a name="document-review-deployment"></a>[Deployment](docs/deployment.md) | Choose an identity provider and prepare a production server. |
| <a name="troubleshooting"></a>[Troubleshooting](docs/troubleshooting.md) | Diagnose startup, import and indexing problems. |
| <a name="architecture"></a>[Architecture](docs/architecture.md) | Understand the data model and module boundaries. |

[Compare and migrate](docs/comparison.md) · [All documentation](docs/README.md) · [Roadmap](ROADMAP.md) · [Release notes](CHANGELOG.md) · [Contribute](CONTRIBUTING.md)

## Contributing

<a name="development-and-testing"></a>

[Development and testing](CONTRIBUTING.md#development-and-testing) · [Open an issue](https://github.com/mike840609/knowledge-hub/issues/new/choose) · [Report a vulnerability privately](SECURITY.md)

## License

Knowledge Hub is released under the [MIT License](LICENSE). You may use, modify, and distribute it, retaining the original copyright and license notices when redistributing. Third-party dependencies retain their respective licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).
