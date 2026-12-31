// @vitest-environment jsdom
import { act, Component, Suspense, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onDemand } from "@/lib/on-demand";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = { name: string };
const Dialog = ({ name }: Props) => <p role="dialog">{name}</p>;

/** Code that arrives when the test says so. */
function delivery() {
  let deliver!: (component: ComponentType<Props>) => void;
  let refuse!: (cause: Error) => void;
  const load = vi.fn(() => new Promise<ComponentType<Props>>((resolve, reject) => { deliver = resolve; refuse = reject; }));
  return { load, deliver: () => act(async () => deliver(Dialog)), refuse: (cause: Error) => act(async () => refuse(cause)) };
}

class Boundary extends Component<{ children: ReactNode }, { message?: string }> {
  state: { message?: string } = {};
  static getDerivedStateFromError(cause: Error) { return { message: cause.message }; }
  render() { return this.state.message ? <p role="alert">{this.state.message}</p> : this.props.children; }
}

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("fetches the code when the component is first drawn, and draws nothing until it arrives", async () => {
  const { load, deliver } = delivery();
  const Part = onDemand(load);
  expect(load).not.toHaveBeenCalled();
  await act(async () => root.render(<Part name="Share link" />));
  expect(load).toHaveBeenCalledTimes(1);
  expect(host.innerHTML).toBe("");
  await deliver();
  expect(host.textContent).toBe("Share link");
  await act(async () => root.render(<Part name="Move to…" />));
  expect(host.textContent).toBe("Move to…");
  expect(load).toHaveBeenCalledTimes(1);
});

it("never suspends, so nothing around it is hidden and no fallback is held", async () => {
  const { load, deliver } = delivery();
  const Part = onDemand(load);
  const waited = vi.fn(() => null);
  const Waiting = waited as unknown as ComponentType;
  await act(async () => root.render(<Suspense fallback={<Waiting />}><p>The page</p><Part name="Share link" /></Suspense>));
  expect(host.textContent).toBe("The page");
  await deliver();
  expect(host.textContent).toBe("The pageShare link");
  expect(waited).not.toHaveBeenCalled();
});

it("draws at once the next time, in the same commit as what opened it", async () => {
  const { load, deliver } = delivery();
  const Part = onDemand(load);
  await act(async () => root.render(<Part name="First" />));
  await deliver();
  await act(async () => root.render(null));
  const emptied: string[] = [];
  const watch = new MutationObserver(records => { for (const node of records.flatMap(record => [...record.addedNodes])) emptied.push(node.textContent ?? ""); });
  watch.observe(host, { childList: true });
  act(() => root.render(<Part name="Second" />));
  expect(host.textContent).toBe("Second");
  await act(async () => {});
  watch.disconnect();
  expect(emptied).toEqual(["Second"]);
  expect(load).toHaveBeenCalledTimes(1);
});

it("gives a failure to the page's error boundary, and asks again the next time", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  const { load, deliver, refuse } = delivery();
  const Part = onDemand(load);
  await act(async () => root.render(<Boundary key="old"><Part name="Share link" /></Boundary>));
  await refuse(new Error("ChunkLoadError"));
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("ChunkLoadError");
  await act(async () => root.render(<Boundary key="new"><Part name="Share link" /></Boundary>));
  await deliver();
  expect(host.textContent).toBe("Share link");
  expect(load).toHaveBeenCalledTimes(2);
  said.mockRestore();
});

it("shows what it is given while it waits, and in place of a failure", async () => {
  const { load, refuse } = delivery();
  const Part = onDemand(load, { waiting: <p role="status">Loading…</p>, failed: <p role="alert">Could not load it.</p> });
  await act(async () => root.render(<Part name="Share link" />));
  expect(host.innerHTML).toBe('<p role="status">Loading…</p>');
  await refuse(new Error("ChunkLoadError"));
  expect(host.innerHTML).toBe('<p role="alert">Could not load it.</p>');
});

it("can be fetched ahead, so that the first time draws at once too", async () => {
  const { load, deliver } = delivery();
  const Part = onDemand(load, { waiting: <p role="status">Loading…</p> });
  Part.preload();
  Part.preload();
  await deliver();
  act(() => root.render(<Part name="Share link" />));
  expect(host.innerHTML).toBe('<p role="dialog">Share link</p>');
  expect(load).toHaveBeenCalledTimes(1);
});

it("says nothing of a failure to fetch ahead, and asks again once it is needed", async () => {
  const { load, deliver, refuse } = delivery();
  const Part = onDemand(load, { failed: <p role="alert">Could not load it.</p> });
  Part.preload();
  await refuse(new Error("ChunkLoadError"));
  await act(async () => root.render(<Part name="Share link" />));
  expect(host.innerHTML).toBe("");
  await deliver();
  expect(host.textContent).toBe("Share link");
  expect(load).toHaveBeenCalledTimes(2);
});
