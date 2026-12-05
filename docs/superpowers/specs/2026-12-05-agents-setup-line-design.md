# Agents page: a setup line that does not leave the token on screen

**Status:** Implemented. Amends the [Agents destination](2026-11-27-agents-destination-design.md)
(step 2 and the freshly issued setup line). The credential, the routes, the CLI and the
Content-Security-Policy are unchanged.

## Problem

After a binding is created or its token rotated, the Agents page shows the one-time setup line in full:

```text
npm install -g <origin>/cli/knowledge-hub.tgz && knowledge-hub install-agent && knowledge-hub configure --hub-url <origin> --binding-id <id> --token khx_…
```

The working token stays on screen until the reader leaves. A screenshot, a screen share or someone
looking over a shoulder captures a credential that reads the whole My Space and writes in Agent
Documents. The words around the line also said less than they should: they did not say what the line
does, and they said "rotate the token if it was pasted anywhere else" without saying where, or that a
lost line is recovered the same way.

## Decision

### Display

- **Masked by default.** The `<pre>` shows the line with the token as `khx_` + eight `•` + the token's
  last four characters (`--token khx_••••••••Ab3d`). Everything else in the line is shown as it is.
  Selecting and copying the text by hand gives only the masked form. The line wraps (`whitespace-pre-wrap
  break-all`) instead of scrolling sideways, so the whole command, masked token included, can be checked
  before copying; wrapping is display only, and Copy gives one line. The old `pr-12` that was meant to keep
  text clear of the copy button never compiled (the replaced padding scale stops at `6`, 24px), which a
  sideways-scrolling line hid; an empty float (`.kh-copy-clearance`, sized by `--kh-copy-clearance`: 24px, and 40px
  under `@media (pointer: coarse)` like the button) at the start of the `<pre>` now keeps the
  first lines clear instead, and adds nothing to the copied text.
- **Copy copies the working line.** `CopyCodeButton` takes an optional `text`: when given, the button
  copies it instead of the `<pre>`'s text. Every other caller is unchanged (they pass nothing, and the
  button still reads the code from the page, as before). The Agents page passes the full line. It also
  passes `failureHint`: when the clipboard refuses, "Could not copy." is followed by what to do by hand
  ("Press Show token, then select the line and copy it by hand.", or without the first step once the token
  is showing), for longer than the plain failure. The token is never revealed on its own.
- **Show token.** A `ghost`/`soft` `sm` button with `Eye` beside the line, labelled "Show token", with
  `aria-pressed` and `aria-controls` naming the line. Pressed, the line shows the token in full; pressed
  again, it is masked again. The label stays the same while the pressed state changes, as the editor's
  Match case and the Inbox's Unread toggles do, so assistive technology announces "Show token, pressed /
  not pressed". It starts unpressed, and starts unpressed again for every newly issued token (the
  component is keyed by the token).
- **The token still lives only in component state.** Nothing is written to `localStorage`,
  `sessionStorage`, a cookie or the URL; masking adds no copy of it anywhere.

### A masked token is refused by `configure`

`storeCredential` (the `--token` flag, `--rotate`, the hidden prompt and stdin all pass through it)
refuses a token containing `•` or any character outside printable ASCII, with a usage error (exit 2)
that names the masked token and the Agents page's Copy setup line and Show token. Nothing is stored.
`tests/unit/task-export-cli.test.ts` covers it.

### Without the token in shell history (exists today)

`knowledge-hub configure` without `--token` already asks for the token at a hidden prompt on a terminal
(and reads stdin otherwise; `tools/knowledge-hub/src/configure.mjs`). The page offers that, unchanged CLI,
as a collapsed alternative under the line, **"Keep the token out of shell history"**: the same line
without `--token …` (it carries no secret, so it is shown in full, with its own Copy), then "Paste the
token when `configure` asks for it; it is not shown as you type." and the token alone as a masked code
block whose Copy copies the full token. Show token reveals both. No environment-variable form is offered,
because the CLI has none.

### Words

- **Issued line.** Lead: "Copy the setup line now. It is shown only once." Then: "Run it on the machine
  you bound. It installs the `knowledge-hub` command and the skills, and saves the token there." Then:
  "The token is a secret: paste the line only into that machine's terminal. If you lose it, or it was
  pasted anywhere else, use Rotate token under Bindings for a new line." The capability sentence (what
  the token reads and writes) is unchanged.
- **Step 2 before a binding exists.** "Once per machine. It appears here, once, when you create the
  binding. It installs the `knowledge-hub` command and the skills, and saves the token on that machine.
  Then type a skill in any project." The muted preview reads through `knowledge-hub configure …`.
- **"Bind again".** Rotating a token does not call for a new binding, only a new setup line, so the
  wording that said "bind again" after a rotation now says what to do. Step 3: "No need to run it again,
  unless you rotate the token or revoke the binding." Under Bindings: "Bind each machine once, then type a
  skill in any project. After rotating a token, run the new setup line on that machine; after revoking a
  binding, create a new one."
- **How to connect another machine.** "Choose Add a machine and create a binding. / Copy the setup line
  it shows, once, and run it on that machine. / Type a skill in your agent."
- **User docs.** `docs/task-export-setup.md` and its zh-TW companion said to open "My Space → Tasks →
  Set up export"; the page is **Agents** in the sidebar. Both now say so, describe the masked line, Copy
  and Show token, and point to the hidden-prompt alternative. The in-app user guide (`user-guide-content.ts`)
  already says Agents and needs no change.

## Rulings

- **Ruling: mask as `khx_••••••••` + last four characters.** Why: the prefix says it is a token, the four
  characters let a reader tell two lines apart, and 24 bits of a 256-bit secret give nothing away. Cost if
  wrong: a hand-copied masked line is not a token. `knowledge-hub configure` refuses it before
  storing anything (a usage error, exit 2: the value contains `•`, or is not printable ASCII), says it is the masked token and
  points to **Copy setup line** or **Show token** on the Agents page. The check is in the CLI because
  the Hub never sees it: a stored masked value would make Node's `fetch` throw on the non-Latin-1 header
  and be reported as a retryable network error (exit 3), so no refusal from the Hub could ever happen.
- **Ruling: a pressed toggle with a fixed label, not "Show"/"Hide" text.** Why: changing the label and the
  state together announces twice and contradicts itself; the repo's other toggles keep one label. Cost if
  wrong: a sighted reader sees only the pressed background and `EyeOff` icon as the "hide" cue.
- **Ruling: offer the hidden prompt, as a collapsed alternative.** Why: it exists today and keeps the
  token out of shell history and the process list, which the setup doc already warns about; collapsed, it
  does not compete with the one-paste path. Cost if wrong: one more control on a one-time panel.
- **Ruling: `CopyCodeButton` gains `text`, rather than a hidden full line in the DOM.** Why: a hidden
  element would still put the token in the page's text for anything that reads it; the prop keeps it in
  React state. The component's "read from the page" rule was about not sending server-rendered code twice
  in page data; a client-only secret is not that case. Cost if wrong: none for other callers, which pass
  nothing.

## Tests

- `tests/unit/task-export-setup-page.test.tsx`: masked by default (the `<pre>` holds neither the token nor
  its middle), Copy copies the full line, Show token reveals and hides with `aria-pressed`, a new token
  starts masked, the alternative's Copy buttons copy the token-free line and the token, and neither
  storage is written.
- `tests/e2e/task-export-my-space.spec.ts`: the issued line is masked on the page, and the clipboard after
  Copy holds the full line with the token. The other e2e specs that read the token from the page press
  Show token first.
