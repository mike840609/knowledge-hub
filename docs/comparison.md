# Choosing a home for your knowledge

[繁體中文](comparison.zh-TW.md) · [Documentation](README.md)

Start with one question. **Where should the next edit happen?** If you write in a local folder, keep editing there and publish snapshots to Knowledge Hub. If you want browser editing and revision history, create or upload individual notes. An agent can also submit work into **Agent Documents** for review.

## Compare workflows

Links lead to each project's own documentation. These are typical workflows. Check your edition, deployment and export format with a small sample before moving a collection.

| Tool | Where the content lives | Markdown and other sources | Agents and collaboration |
| --- | --- | --- | --- |
| [Knowledge Hub](deployment.md) | Self-hosted web app with MariaDB | Browser notes, agent documents and manually refreshed Markdown folders. Download Markdown or a My Space ZIP. | Codex, Claude Code and OpenCode workflows, passage discussions and replies. [Access and limits](task-export-setup.md) |
| [Notion](https://www.notion.com/help/export-your-content) | Hosted workspace | Pages and databases. Export Markdown and CSV for a snapshot. | [Notion MCP](https://developers.notion.com/docs/mcp), shared editing and comments. |
| [Obsidian](https://help.obsidian.md/) | Local vault on your device | Edit Markdown files directly. Plugins may add their own syntax. | Local tools can work on vault files. Sharing depends on your sync or publishing setup. |
| [Outline](https://github.com/outline/outline) | Hosted or [self-hosted](https://docs.getoutline.com/s/hosting/) team wiki | Collections and documents with Markdown import and export. | Team editing and comments. Check the [API](https://www.getoutline.com/developers) for your integration. |
| [AppFlowy](https://github.com/AppFlowy-IO/AppFlowy) | Local app with cloud or self-hosted collaboration | Documents and databases. Test document export separately from database views. | Built-in AI features and collaborative workspaces. |
| [AFFiNE](https://github.com/toeverything/AFFiNE) | Local-first, cloud or self-hosted | Documents and visual boards. Preserve a copy of the board when exporting text. | AI assistance and real-time collaboration on documents and canvases. |

If you rely on live co-editing, relational databases, offline-first editing or whiteboards, test those requirements first. Knowledge Hub focuses on searchable Markdown, links and review. Search is keyword-based. Local attachment bytes, plugin behavior and another system's access rules do not transfer with Markdown.

## Try one workflow

- **Personal second brain** — Create two notes, link them with `[[Title]]`, then follow the backlink or inspect the local graph.
- **Engineering proposals** — [Send a draft](task-export-setup.md) with `$hub-push` in Codex or `/hub-push` in Claude Code or OpenCode. Discuss a passage, then bring the feedback back to the agent.
- **Shared handbook** — Each user has a personal My Space. On a [deployment with individual sign-in](deployment.md), the owner can send a share link to named readers or allow anyone with the link to read it. Choose a note, folder or source carefully. A link to a selected note in a shared folder still grants access to the folder. Legacy Team workspaces are inaccessible. Keep single-operator Compose private, since every username uses the same identity.
- **Project decisions** — Record context, options and the decision in a browser note. Link the proposal and compare saved revisions when the decision changes.
- **Local Markdown collection** — Try the [sample wiki](getting-started.md), then preview a copy of your folder. Apply a second preview after editing a file locally.

## Bring your notes

Start with [Markdown folders](migration/from-markdown.md), [Obsidian](migration/from-obsidian.md), [Notion](migration/from-notion.md) or [another wiki](migration/from-existing-wiki.md). Keep the source backup until you have checked links, images, permissions and a second import. See [features and export limits](features.md).
