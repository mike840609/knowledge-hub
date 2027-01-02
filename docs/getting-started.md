# Getting started

[English](getting-started.md) · [繁體中文](getting-started.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

## Quick start

### Prerequisites

| Requirement | Notes |
| --- | --- |
| Node.js **≥ 20.19.0, < 25** | [`.node-version`](../.node-version) specifies 24.19.0 |
| pnpm 12 | Default for local development; npm is the fallback (see [Local pnpm](development/maintainers.md#local-pnpm)) |
| Docker + Compose v2 | Must support `up --wait`; runs MariaDB 10.11 |
| `make`, Git | Without `make`, use the steps below |

```bash
git clone https://github.com/mike840609/knowledge-hub.git
cd knowledge-hub
make check-env
make bootstrap
make dev
```

Open **http://127.0.0.1:3000/** to enter My Space.

`make bootstrap` uses pnpm when pnpm 12 is installed and falls back to `npm ci`. It installs dependencies, copies `.env.example` to `.env` if none exists (an existing `.env` is preserved), starts the database, runs migrations, and loads development fixtures. The example database credentials are for local development only.

<details>
<summary><b>Without make</b></summary>

```bash
pnpm install
cp .env.example .env  # First setup only; preserve and review an existing .env
docker compose up -d --wait mariadb
pnpm run db:migrate
pnpm run db:seed
pnpm run dev
```

Without pnpm 12, install with `npm ci` and use `npm run db:migrate`, `npm run db:seed` and `npm run dev` for the remaining package commands.

</details>

See [your first workflow](#your-first-workflow) for a sample wiki to try.

### Codespaces and Dev Containers

Open the repository in a GitHub Codespace or use **Dev Containers: Reopen in Container** in VS Code. The container installs the pinned Node version, Docker and Compose, then runs `make setup`. Run `make check-env`, `make db-seed` and `make dev` in its terminal. Open forwarded port 3000. Keep the port private because development uses a local identity. MariaDB runs inside the development environment. Export anything you need before deleting or rebuilding it.

### Before submitting changes

Run `make check-project` after installing dependencies. CI checks the Dev Container Node pin, direct dependency specifications in both lockfiles, and relative file links in the root and current guides. The link check skips external URLs, fragments, site routes and historical design records. See [maintainer notes](development/maintainers.md#local-pnpm) when changing dependencies.

## Your first workflow

1. On an empty Home, choose **Create document** to write a note you can edit here, **Import a folder** to bring in local Markdown files, or **Try a sample wiki** to choose a ready-made handbook in English or Traditional Chinese. Folder imports, including the sample, are read-only in the Hub.
2. For imports, review additions, updates, archives, and diagnostics in Preview before applying.
3. Use `[[Document title]]` in editable notes to link documents, then choose **Knowledge ▾ → Graph** in the expanded sidebar to explore relationships.
4. Save a note before creating a read-only share link or downloading its Markdown.
5. When your local source changes, select the folder again and follow Preview → Apply.

Once you have a document, Home suggests the next step above Drafts and Recent. Select the progress count to review all four steps. **Hide guidance** saves your choice. To bring the guide back, open **Home actions → Show getting started guide**.

### User guide

Open the account menu at the bottom of the sidebar and select **Help & guides** (`/help`, the same address for everyone; the folder format reference is at `/help#format-reference`). The in-app English and Traditional Chinese manual covers first import, repeat sync, permissions and recovery, reading, search, Insights, sharing, discussions and export. Preview and sync errors link to the relevant sections. The **Import folder → Read the guide** path continues to cover Markdown structure, `knowledge_id` and configured import limits.

Both languages live in `src/components/help/user-guide-content.ts`; update them together when workflows change.

---

[Documentation](README.md) · [Features →](features.md)
