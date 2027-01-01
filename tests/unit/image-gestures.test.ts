import { describe, expect, it } from "vitest";
import { startAt, viewer, type Frame, type ViewerAction, type ViewerState } from "@/components/knowledge/image-gestures";

/** A stage of 400 by 600 with a picture that is as wide as it, and the third of five on screen. */
const frame: Frame = { stage: { width: 400, height: 600 }, picture: { width: 400, height: 300 }, natural: 800, count: 5 };
const view = ({ zoom, x, y }: ViewerState) => ({ zoom, x, y });
const WHOLE = { zoom: 1, x: 0, y: 0 };

type Step = ViewerAction | [string, number, number, number?];
/** `["down 1", x, y, time]` and so on, for the finger with that number; a mouse is `"down mouse"`. */
function play(steps: Step[], from = startAt(2), on = frame) {
  return steps.reduce((state, step) => {
    if (!Array.isArray(step)) return viewer(state, step, on);
    const [name, x, y, time = 0] = step;
    const [type, who] = name.split(" ");
    const finger = { id: Number(who) || 0, x, y };
    return viewer(state, type === "down" ? { type, finger, time, mouse: who === "mouse" } : type === "up" ? { type, finger, time } : { type: "drag", finger }, on);
  }, from);
}
const zoomed = (zoom: number, x = 0, y = 0): ViewerState => ({ ...startAt(2), zoom, x, y });

describe("the zoom buttons", () => {
  it("go in half steps from the whole picture to 300%, and no further", () => {
    let state = startAt(0);
    const zooms = [1, 1, 1, 1, 1].map(() => (state = viewer(state, { type: "zoom", by: 1 }, frame)).zoom);
    expect(zooms).toEqual([1.5, 2, 2.5, 3, 3]);
    const back = [1, 1, 1, 1, 1].map(() => (state = viewer(state, { type: "zoom", by: -1 }, frame)).zoom);
    expect(back).toEqual([2.5, 2, 1.5, 1, 1]);
  });

  it("go on to a large picture's own size, in growing steps", () => {
    const wide = { ...frame, natural: 4000 };
    let state: ViewerState = zoomed(3);
    for (let i = 0; i < 20; i++) state = viewer(state, { type: "zoom", by: 1 }, wide);
    expect(state.zoom).toBe(10);
    expect(viewer(zoomed(3), { type: "zoom", by: 1 }, wide).zoom).toBe(3.75);
    expect(viewer(zoomed(3.75), { type: "zoom", by: -1 }, wide).zoom).toBe(3);
  });

  it("say when the picture cannot come any closer", () => {
    const at = (zoom: number, on = frame) => viewer(zoomed(zoom), { type: "zoom", by: 1 }, on).full;
    expect([at(1), at(2), at(2.5), at(3)]).toEqual([false, false, true, true]);
    expect([at(2.5, { ...frame, natural: 4000 }), at(9, { ...frame, natural: 4000 })]).toEqual([false, true]);
    expect(viewer(viewer(zoomed(2.5), { type: "zoom", by: 1 }, frame), { type: "reset" }, frame).full).toBe(false);
    // Nothing is measured before the picture has loaded.
    expect(viewer(startAt(0), { type: "zoom", by: 1 }, { stage: { width: 0, height: 0 }, picture: { width: 0, height: 0 }, natural: 0, count: 1 })).toMatchObject({ zoom: 1.5, full: false });
  });

  it("keep the middle of the stage in the middle, and the picture over the stage", () => {
    expect(view(viewer(zoomed(2, 100, 0), { type: "zoom", by: 1 }, frame))).toEqual({ zoom: 2.5, x: 125, y: 0 });
    // At 200% the right edge can come in 200px at most.
    expect(view(viewer(zoomed(2.5, 300, 0), { type: "zoom", by: -1 }, frame))).toEqual({ zoom: 2, x: 200, y: 0 });
    expect(view(viewer(zoomed(3, 250, 100), { type: "reset" }, frame))).toEqual(WHOLE);
  });
});

describe("two fingers", () => {
  it("zoom about the point between them", () => {
    const state = play([["down 1", 50, -100], ["down 2", 150, -100], ["drag 1", 0, -100], ["drag 2", 200, -100]]);
    expect(state.zoom).toBe(2);
    // What was under (100, -100) still is: 100 = x + 2 · 100, and -100 = y + 2 · -100, but y stops where the picture still covers.
    expect(view(state)).toEqual({ zoom: 2, x: -100, y: 0 });
    const tall = { ...frame, picture: { width: 400, height: 600 } };
    expect(view(play([["down 1", 50, -100], ["down 2", 150, -100], ["drag 1", 0, -100], ["drag 2", 200, -100]], startAt(2), tall))).toEqual({ zoom: 2, x: -100, y: 100 });
  });

  it("move the picture as they move together", () => {
    const state = play([["down 1", -50, 0], ["down 2", 50, 0], ["drag 1", -100, 0], ["drag 2", 100, 0], ["drag 1", -60, 0], ["drag 2", 140, 0]]);
    expect(view(state)).toEqual({ zoom: 2, x: 40, y: 0 });
  });

  it("stop at the whole picture and at the largest size", () => {
    expect(play([["down 1", -100, 0], ["down 2", 100, 0], ["drag 1", -10, 0], ["drag 2", 10, 0]]).zoom).toBe(1);
    expect(play([["down 1", -10, 0], ["down 2", 10, 0], ["drag 1", -200, 0], ["drag 2", 200, 0]]).zoom).toBe(3);
    // Two fingers at the same point have no distance to compare with.
    expect(play([["down 1", 0, 0], ["down 2", 0, 0], ["drag 2", 2, 0]]).zoom).toBe(2);
  });

  it("never step, however far they or the finger that stays go", () => {
    const pinched = play([["down 1", 0, 0], ["down 2", 20, 0], ["drag 1", -200, 0], ["drag 2", -180, 0], ["up 2", -180, 0]]);
    expect(pinched.index).toBe(2);
    const after = play([["drag 1", -400, 0], ["up 1", -400, 0]], pinched);
    expect(after.index).toBe(2);
    expect(after.pull).toBe(0);
    expect(after.fingers).toEqual([]);
  });

  it("leave the picture to the finger that stays, without a jump", () => {
    const state = play([["down 1", -50, 0], ["down 2", 50, 0], ["drag 1", -100, 0], ["drag 2", 100, 0], ["up 2", 100, 0]]);
    expect(view(state)).toEqual({ zoom: 2, x: 0, y: 0 });
    expect(view(play([["drag 1", -130, 0]], state))).toEqual({ zoom: 2, x: -30, y: 0 });
    // The other comes back: a new pinch from here.
    expect(play([["down 2", 70, 0], ["drag 2", -30, 0]], state).zoom).toBe(1);
  });

  it("pay no attention to a third", () => {
    const two: Step[] = [["down 1", -50, 0], ["down 2", 50, 0]];
    expect(play([...two, ["down 3", 0, 200], ["drag 3", 0, 0], ["drag 1", -100, 0], ["drag 2", 100, 0]]).zoom).toBe(2);
  });
});

describe("one finger on a zoomed picture", () => {
  it("moves it, and stops at its edges", () => {
    const state = play([["down 1", 0, 0], ["drag 1", 60, 40]], zoomed(2));
    // The picture is no higher than the stage at 200%, so it stays in the middle there.
    expect(view(state)).toEqual({ zoom: 2, x: 60, y: 0 });
    expect(view(play([["drag 1", 900, 0]], state)).x).toBe(200);
    expect(view(play([["drag 1", -900, 0], ["up 1", -900, 0]], state)).x).toBe(-200);
  });

  it("never steps", () => {
    expect(play([["down 1", 0, 0], ["drag 1", -900, 0], ["up 1", -900, 0]], zoomed(2)).index).toBe(2);
  });
});

describe("a swipe on the whole picture", () => {
  const swipe = (x: number, y = 0, from = startAt(2), on = frame) => play([["down 1", 0, 0], ["drag 1", x / 4, y / 4], ["drag 1", x, y], ["up 1", x, y]], from, on);

  it("follows the finger, then steps to the next or the previous picture", () => {
    const held = play([["down 1", 0, 0], ["drag 1", -50, 0]]);
    expect([held.pull, held.live, held.index]).toEqual([-50, true, 2]);
    const next = swipe(-80);
    expect([next.index, next.pull, next.live, view(next)]).toEqual([3, 0, false, WHOLE]);
    expect(swipe(80).index).toBe(1);
  });

  it("needs 80px, or a fifth of a narrow stage", () => {
    expect(swipe(-79)).toMatchObject({ index: 2, pull: 0, live: false });
    const narrow = { ...frame, stage: { width: 300, height: 500 } };
    expect(swipe(-59, 0, startAt(2), narrow).index).toBe(2);
    expect(swipe(-60, 0, startAt(2), narrow).index).toBe(3);
  });

  it("is not one that starts up or down, even when it turns", () => {
    const state = play([["down 1", 0, 0], ["drag 1", 4, 12], ["drag 1", -300, 20], ["up 1", -300, 20]]);
    expect([state.index, state.pull]).toEqual([2, 0]);
    expect(play([["down 1", 0, 0], ["drag 1", -7, -7]]).pull).toBe(0);
  });

  it("does not count before it is clear which way it goes", () => {
    expect(play([["down 1", 0, 0], ["drag 1", -9, 0]]).pull).toBe(0);
  });

  it("gives a little at either end and returns", () => {
    expect(play([["down 1", 0, 0], ["drag 1", 200, 0]], startAt(0)).pull).toBe(50);
    expect(play([["down 1", 0, 0], ["drag 1", -200, 0]], startAt(4)).pull).toBe(-50);
    expect(swipe(200, 0, startAt(0))).toMatchObject({ index: 0, pull: 0 });
    expect(swipe(-200, 0, startAt(4))).toMatchObject({ index: 4, pull: 0 });
  });

  it("becomes a pinch when a second finger comes down", () => {
    const state = play([["down 1", 0, 0], ["drag 1", -70, 0], ["down 2", 30, 0], ["drag 1", -120, 0], ["up 2", 30, 0], ["up 1", -120, 0]]);
    expect(state.index).toBe(2);
    expect(state.zoom).toBeGreaterThan(1);
  });
});

describe("a double tap", () => {
  const tap = (x: number, y: number, time: number, length = 60): Step[] => [["down 1", x, y, time], ["up 1", x, y, time + length]];

  it("goes to 200% at that point, and back", () => {
    const closer = play([...tap(100, 50, 0), ...tap(104, 50, 200)]);
    expect(view(closer)).toEqual({ zoom: 2, x: -104, y: 0 });
    expect(closer.live).toBe(false);
    expect(view(play([...tap(0, 0, 1000), ...tap(0, 0, 1200)], closer))).toEqual(WHOLE);
  });

  it("fills the stage with a long picture, which 200% would leave too small to read", () => {
    const long: Frame = { ...frame, picture: { width: 75, height: 600 }, natural: 1080 };
    const closer = play([...tap(0, 100, 0), ...tap(0, 100, 200)], startAt(2), long);
    expect(closer.zoom).toBeCloseTo(400 / 75);
    expect(closer.y).toBeCloseTo(100 - 100 * 400 / 75);
    // No further than its own size, and a small picture is not blown up.
    expect(play([...tap(0, 0, 0), ...tap(0, 0, 200)], startAt(2), { ...long, natural: 300 }).zoom).toBe(4);
    expect(play([...tap(0, 0, 0), ...tap(0, 0, 200)], startAt(2), { ...frame, picture: { width: 40, height: 40 }, natural: 40 }).zoom).toBe(2);
  });

  it("is two short taps, close together in time and place", () => {
    for (const steps of [
      tap(0, 0, 0),
      [...tap(0, 0, 0), ...tap(0, 0, 400)],
      [...tap(0, 0, 0), ...tap(40, 0, 200)],
      [...tap(0, 0, 0), ...tap(0, 0, 200, 500)],
      [...tap(0, 0, 0), ["down 1", 0, 0, 200], ["drag 1", 0, 30], ["up 1", 0, 0, 260]] as Step[],
      // Two fingers that come down and leave are no tap.
      [["down 1", 0, 0, 0], ["down 2", 30, 0, 10], ["up 2", 30, 0, 50], ["up 1", 0, 0, 60], ...tap(0, 0, 200)] as Step[],
    ]) expect(play(steps).zoom).toBe(1);
  });

  it("starts over after it, so a third tap is a first one", () => {
    expect(play([...tap(0, 0, 0), ...tap(0, 0, 200), ...tap(0, 0, 400)]).zoom).toBe(2);
  });
});

describe("a cancelled gesture", () => {
  it("puts the picture back where the first finger found it", () => {
    const found = zoomed(2, 60, 0);
    for (const steps of [
      [["down 1", 0, 0], ["drag 1", -90, 0]],
      [["down 1", 0, 0], ["drag 1", -90, 0], ["down 2", 100, 0], ["drag 2", 300, 0]],
      [["down 1", 0, 0], ["down 2", 100, 0], ["drag 2", 300, 0], ["up 2", 300, 0], ["drag 1", -50, 0]],
    ] as Step[][]) {
      const state = play([...steps, { type: "cancel" }, ["drag 1", -200, 0], ["up 1", -200, 0]], found);
      expect(view(state)).toEqual({ zoom: 2, x: 60, y: 0 });
      expect([state.index, state.pull, state.live, state.fingers]).toEqual([2, 0, false, []]);
    }
    expect(play([["down 1", 0, 0], ["drag 1", -300, 0], { type: "cancel" }])).toMatchObject({ index: 2, pull: 0 });
    expect(play([["down 1", 0, 0], ["down 2", 10, 0], ["drag 2", 100, 0], { type: "cancel" }])).toMatchObject({ zoom: 1, full: false });
  });
});

describe("the mouse and the wheel", () => {
  it("drags a zoomed picture and never swipes", () => {
    expect(view(play([["down mouse", 0, 0], ["drag mouse", 50, 0]], zoomed(2))).x).toBe(50);
    const state = play([["down mouse", 0, 0], ["drag mouse", -300, 0], ["up mouse", -300, 0]]);
    expect([state.index, state.pull]).toEqual([2, 0]);
    // A double click is the browser's to tell, and comes as `toggle`.
    expect(play([["down mouse", 0, 0, 0], ["up mouse", 0, 0, 50], ["down mouse", 0, 0, 100], ["up mouse", 0, 0, 150]]).zoom).toBe(1);
    expect(view(viewer(startAt(2), { type: "toggle", at: { x: 50, y: 0 } }, frame))).toEqual({ zoom: 2, x: -50, y: 0 });
  });

  it("zooms at the pointer with Ctrl, and moves a zoomed picture without", () => {
    const state = viewer(startAt(2), { type: "wheel", at: { x: 100, y: 0 }, x: 0, y: -10, ctrl: true }, frame);
    expect(state.zoom).toBeCloseTo(Math.exp(0.1));
    expect(state.x).toBeCloseTo(100 - 100 * Math.exp(0.1));
    // One notch of a mouse wheel is a hundred of a trackpad's steps, and must not go from one end to the other.
    expect(viewer(startAt(2), { type: "wheel", at: { x: 0, y: 0 }, x: 0, y: -120, ctrl: true }, frame).zoom).toBeLessThan(1.5);
    expect(view(viewer(zoomed(2), { type: "wheel", at: { x: 0, y: 0 }, x: 30, y: 10, ctrl: false }, frame))).toEqual({ zoom: 2, x: -30, y: 0 });
    expect(view(viewer(startAt(2), { type: "wheel", at: { x: 0, y: 0 }, x: 30, y: 10, ctrl: false }, frame))).toEqual(WHOLE);
  });
});

describe("a button or the wheel while the picture is held", () => {
  it("goes on from there", () => {
    const held: Step[] = [["down mouse", 0, 0], ["drag mouse", 40, 0]];
    const closer = play([...held, { type: "zoom", by: 1 }, ["drag mouse", 50, 0]], zoomed(2));
    expect(view(closer)).toEqual({ zoom: 2.5, x: 60, y: 0 });
    expect(view(play([...held, { type: "reset" }, ["drag mouse", 50, 0]], zoomed(2)))).toEqual(WHOLE);
  });
});

describe("stepping", () => {
  it("starts over with the whole picture, and stops at the ends", () => {
    expect(viewer(zoomed(2, 50, 0), { type: "step", by: 1 }, frame)).toEqual(startAt(3));
    const last = zoomed(2);
    last.index = 4;
    expect(viewer(last, { type: "step", by: 1 }, frame)).toBe(last);
    expect(viewer(startAt(0), { type: "step", by: -1 }, frame).index).toBe(0);
  });

  it("lets go of a finger that is still down", () => {
    const state = play([["down 1", 0, 0], ["drag 1", -50, 0], { type: "step", by: 1 }, ["drag 1", -300, 0], ["up 1", -300, 0]]);
    expect(state).toMatchObject({ index: 3, pull: 0 });
  });
});

describe("moving with the keyboard, and a window that changes", () => {
  it("stops at the picture's edges", () => {
    expect(view(viewer(zoomed(2, 180, 0), { type: "move", x: 60, y: 60 }, frame))).toEqual({ zoom: 2, x: 200, y: 0 });
    const narrower = { ...frame, stage: { width: 300, height: 600 }, picture: { width: 300, height: 225 } };
    expect(view(viewer(zoomed(2, 200, 0), { type: "refit" }, narrower))).toEqual({ zoom: 2, x: 150, y: 0 });
  });
});
