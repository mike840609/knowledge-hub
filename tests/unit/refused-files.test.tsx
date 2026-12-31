// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unsafeImageUrls, useRefusedFiles } from "@/components/knowledge/use-refused-files";

/** A file pasted or dropped on a page being edited is refused aloud (2026-12-27-operation-gaps-design.md, part 3). */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const say = vi.fn();
function Page() { useRefusedFiles(say); return <><div id="editor" contentEditable suppressContentEditableWarning /><textarea /><p>Beside</p></>; }
let root: Root;
let host: HTMLElement;
beforeEach(() => { say.mockClear(); host = document.body.appendChild(document.createElement("div")); root = createRoot(host); act(() => root.render(<Page />)); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

type Held = { files: number; types: string[]; text?: string };
function fire(kind: "paste" | "drop" | "dragover", held: Held, target: string) {
  const data = { files: { length: held.files }, types: held.types, dropEffect: "", getData: (type: string) => type === "text/plain" ? held.text ?? "" : "" };
  const event = new Event(kind, { bubbles: true, cancelable: true });
  Object.assign(event, kind === "paste" ? { clipboardData: data } : { dataTransfer: data });
  host.querySelector(target)!.dispatchEvent(event);
  return event;
}
const SAID = "This field doesn’t accept files. To add a picture, use Insert image in the note.";

describe("plain text that a field would insert", () => {
  it("leaves ordinary type annotations and web links alone", () => {
    expect(unsafeImageUrls("function put(blob:Blob) { /* https://example.com/assets/50%.png */ }")).toEqual([]);
  });
  it("recognizes a shared image address even beside a literal percent sign", () => {
    expect(unsafeImageUrls("/s/secret/assets/photo%")).toEqual([0]);
    expect(unsafeImageUrls("https://hub.test/api/shares/secret/%61ssets/photo%")).toEqual([0]);
  });
  it.each(["blob:http://localhost/id", "blob:https://example.com/id", "blob:null/id", "data:image/png;base64,AAAA", "/s/secret/assets/photo", "/api/shares/secret/assets/photo"])("finds %s within text", url => {
    expect(unsafeImageUrls(`see ![photo](${url})`)).toEqual(["see ![photo](".length]);
  });
});

describe("a pasted file", () => {
  it.each(["#editor", "textarea"])("in %s says so, and puts nothing in", (target) => {
    expect(fire("paste", { files: 1, types: ["Files"] }, target).defaultPrevented).toBe(true);
    expect(say).toHaveBeenCalledExactlyOnceWith(SAID);
  });
  it("lets an editable note handle a screenshot itself, but protects neighboring fields", () => {
    host.querySelector("#editor")!.setAttribute("data-image-upload", "");
    expect(fire("paste", { files: 1, types: ["Files"] }, "#editor").defaultPrevented).toBe(false);
    expect(say).not.toHaveBeenCalled();
    expect(fire("paste", { files: 1, types: ["Files"] }, "textarea").defaultPrevented).toBe(true);
    expect(say).toHaveBeenCalledExactlyOnceWith(SAID);
  });
  it("beside its text (a table from a spreadsheet, a picture from a page) is pasted as before", () => {
    expect(fire("paste", { files: 1, types: ["text/plain", "Files"], text: "A\tB" }, "#editor").defaultPrevented).toBe(false);
    expect(fire("paste", { files: 1, types: ["text/html", "Files"] }, "#editor").defaultPrevented).toBe(false);
    expect(fire("paste", { files: 0, types: ["text/plain"], text: "words" }, "#editor").defaultPrevented).toBe(false);
    expect(say).not.toHaveBeenCalled();
  });
});

describe("a dropped file", () => {
  it("does not open in place of the page, and says so", () => {
    expect(fire("dragover", { files: 0, types: ["Files"] }, "#editor").defaultPrevented).toBe(true);
    expect(fire("drop", { files: 1, types: ["Files"] }, "#editor").defaultPrevented).toBe(true);
    expect(say).toHaveBeenCalledExactlyOnceWith(SAID);
  });
  it("is not confused with text or a block dragged inside the page", () => {
    expect(fire("dragover", { files: 0, types: ["text/plain", "text/html"] }, "#editor").defaultPrevented).toBe(false);
    expect(fire("drop", { files: 0, types: ["text/plain"], text: "words" }, "#editor").defaultPrevented).toBe(false);
    expect(say).not.toHaveBeenCalled();
  });
  it("that carries an address or text (a picture dragged from a web page) still goes into a field as that", () => {
    const picture = { files: 1, types: ["Files", "text/uri-list", "text/html"] };
    for (const target of ["textarea", "#editor"]) for (const kind of ["dragover", "drop"] as const) expect(fire(kind, picture, target).defaultPrevented).toBe(false);
    expect(say).not.toHaveBeenCalled();
    // Beside a field there is nothing to put the address in.
    expect(fire("drop", picture, "p").defaultPrevented).toBe(true);
    expect(say).toHaveBeenCalledTimes(1);
  });
  it("is refused over a field that takes no such drop, where the browser would open the picture", () => {
    const picture = { files: 1, types: ["Files", "text/uri-list", "text/html"] };
    host.querySelector("textarea")!.disabled = true;
    expect(fire("drop", picture, "textarea").defaultPrevented).toBe(true);
    host.querySelector("textarea")!.disabled = false;
    // A plain field has no use for HTML alone, and what is not editable inside the editor takes nothing.
    expect(fire("drop", { files: 1, types: ["Files", "text/html"] }, "textarea").defaultPrevented).toBe(true);
    const island = host.querySelector("#editor")!.appendChild(document.createElement("div"));
    island.id = "island";
    island.setAttribute("contenteditable", "false");
    expect(fire("drop", picture, "#island").defaultPrevented).toBe(true);
    expect(say).toHaveBeenCalledTimes(3);
  });
  it("is left to whoever takes it", () => {
    const taken = (event: Event) => event.preventDefault();
    host.addEventListener("drop", taken);
    fire("drop", { files: 1, types: ["Files"] }, "#editor");
    expect(say).not.toHaveBeenCalled();
  });
});
