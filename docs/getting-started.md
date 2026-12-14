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

If pnpm is unavailable, run `rm -rf node_modules .next && npm ci` instead of `pnpm install`.

</details>

See [your first workflow](#your-first-workflow) for a sample wiki to try.

## Your first workflow

1. Choose **Create document** to write a note, or **Import folder** to bring in a Markdown folder. The import page links to the folder format guide and offers **Try with a sample wiki**, which imports a ready-made folder (English or Traditional Chinese, from `public/sample-wiki/`) through the normal Preview → Apply flow.
2. For imports, review additions, updates, archives, and diagnostics in Preview before applying.
3. Use `[[Document title]]` in editable notes to link documents, then choose **Knowledge ▾ → Graph** in the expanded sidebar to explore relationships.
4. Save a note before creating a read-only share link or downloading its Markdown.
5. When your local source changes, select the folder again and follow Preview → Apply.

### User guide

Open the account menu at the bottom of the sidebar and select **Help & guides** (`/help`, the same address for everyone; the folder format reference is at `/help#format-reference`). The in-app English and Traditional Chinese manual covers first import, repeat sync, permissions and recovery, reading, search, Insights, sharing, discussions and export. Preview and sync errors link to the relevant sections. The **Import folder → Read the guide** path continues to cover Markdown structure, `knowledge_id` and configured import limits.

Both languages live in `src/components/help/user-guide-content.ts`; update them together when workflows change.

---

[Documentation](README.md) · [Features →](features.md)
