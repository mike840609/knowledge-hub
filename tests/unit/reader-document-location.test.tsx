// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentPane } from "@/components/knowledge/document-pane";
import { blockOrigin, readerDocumentPath } from "@/components/knowledge/editor/editor-location";
import { documentViewPath, ownerDiscussionUrl } from "@/lib/hub-paths";

const workspaceId = "0199f100-0000-7000-8000-000000000001";
const sourceId = "0199f100-0000-7000-8000-000000000101";
const documentId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const short = "/d/AZLzpFtsfY6fASNFZ4mrzQ";
const scoped = `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`;
afterEach(() => {
  delete document.documentElement.dataset.workspaceUrls;
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});

it.each([["legacy", scoped], ["scoped", scoped], ["personal", short]])(
  "uses the displayed document's output mode (%s) for copied headings, blocks, excerpts and discussions",
  (mode, expected) => {
    history.replaceState(null, "", short + "?graph=2");
    document.documentElement.dataset.workspaceUrls = mode;
    const href = documentViewPath({ workspaceId, sourceId, documentId, includeArchived: true, revisionNo: 4 });
    document.body.innerHTML = renderToStaticMarkup(
      <main id="kh-workspace-main" data-workspace-id={workspaceId} data-workspace-type="PERSONAL">
        <DocumentPane documentHref={href}><article>Document</article></DocumentPane>
      </main>,
    );
    const path = readerDocumentPath(document.querySelector("article"));
    expect(path).toBe(expected + "?includeArchived=true&revision=4");
    expect(blockOrigin(path)).toEqual({ workspaceId, documentId });
    expect(ownerDiscussionUrl(new URL(path, location.origin), documentId)).toBe(
      location.origin + path + "&thread=" + documentId,
    );
  },
);
