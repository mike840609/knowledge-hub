/**
 * What the fingers, the mouse, the wheel and the buttons do to the picture in the viewer
 * (docs/superpowers/specs/2027-01-01-image-rows-and-viewer-design.md §7). Arithmetic only: points are in px from the
 * middle of the stage, and a zoom of 1 is the whole picture.
 */
export type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Finger = Point & { id: number };
/** `x` and `y` are how far the picture's middle stands from the stage's. */
type Place = Point & { zoom: number };
type Shown = Pick<ViewerState, "zoom" | "x" | "y" | "full">;

/** The stage, the picture as it stands at a zoom of 1, its own width in px, and how many pictures there are. */
export type Frame = { stage: Size; picture: Size; natural: number; count: number };

type Gesture = {
  /** Where the first finger found the picture. A cancelled gesture goes back there. */
  origin: Shown;
  /** The picture and the fingers as they stood when a finger last came or went. Movement is counted from here. */
  from: Shown;
  fingers: Finger[];
  time: number;
  /** What one finger on the whole picture is doing. `spent` does nothing more until every finger is up. */
  swipe: "maybe" | "on" | "spent";
  tap: boolean;
};

export type ViewerState = Place & {
  index: number;
  /** How far a swipe has pulled the pictures sideways. */
  pull: number;
  /** The change follows a hand that is still moving, so it is not animated. */
  live: boolean;
  /** It cannot come any closer. */
  full: boolean;
  fingers: Finger[];
  gesture: Gesture | null;
  /** Where and when the last tap ended. */
  tap: (Point & { time: number }) | null;
};

export type ViewerAction =
  | { type: "down"; finger: Finger; time: number; mouse?: boolean }
  | { type: "drag"; finger: Finger }
  | { type: "up"; finger: Finger; time: number }
  | { type: "cancel" }
  | { type: "step"; by: 1 | -1 }
  | { type: "zoom"; by: 1 | -1 }
  | { type: "reset" }
  | { type: "toggle"; at: Point }
  | { type: "wheel"; at: Point; x: number; y: number; ctrl: boolean }
  | { type: "move"; x: number; y: number }
  | { type: "refit" };

const WHOLE: Shown = { zoom: 1, x: 0, y: 0, full: false };
const MIDDLE: Point = { x: 0, y: 0 };
const CLOSER = 2;
const CLOSEST = 3;
/** How far a finger wanders while it means to stand still. */
const STILL = 10;
const TAP_TIME = 300;
const TAP_SPACE = 24;
const SWIPE = 80;

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));
const apart = (one: Point, other: Point) => Math.hypot(one.x - other.x, one.y - other.y);
const between = (one: Point, other: Point): Point => ({ x: (one.x + other.x) / 2, y: (one.y + other.y) / 2 });

export const startAt = (index: number): ViewerState => ({ ...WHOLE, index, pull: 0, live: false, fingers: [], gesture: null, tap: null });

/** The zoom at which the picture has its own size. */
const ownSize = ({ natural, picture }: Frame) => picture.width ? natural / picture.width : 1;

/** The nearest place where the picture still covers the stage, or stands in the middle of it where it is smaller. */
function within({ zoom, x, y }: Place, { stage, picture }: Frame): Place {
  const across = Math.max(0, (picture.width * zoom - stage.width) / 2);
  const down = Math.max(0, (picture.height * zoom - stage.height) / 2);
  return { zoom, x: clamp(x, 0 - across, across), y: clamp(y, 0 - down, down) };
}

/** Zooms so that what stood under `at` stands under `to`: to 300%, or to its own size where that is more. */
function zoomTo(from: Place, zoom: number, frame: Frame, at: Point, to = at): Shown {
  const most = Math.max(CLOSEST, ownSize(frame));
  const next = clamp(zoom, 1, most);
  const by = next / from.zoom;
  return { ...within({ zoom: next, x: to.x - (at.x - from.x) * by, y: to.y - (at.y - from.y) * by }, frame), full: next === most };
}

const nextZoom = (zoom: number, by: 1 | -1) => by > 0
  ? zoom < CLOSEST ? Math.min(CLOSEST, zoom + 0.5) : zoom * 1.25
  : zoom > CLOSEST ? Math.max(CLOSEST, zoom / 1.25) : zoom - 0.5;

/** Between the whole picture and a closer look: 200%, or what a long picture needs to fill the stage. */
function toggled(from: Place, frame: Frame, at: Point): Shown {
  if (from.zoom > 1) return WHOLE;
  const { stage, picture } = frame;
  const fill = picture.width && picture.height ? Math.max(stage.width / picture.width, stage.height / picture.height) : 1;
  return zoomTo(from, Math.max(CLOSER, Math.min(fill, ownSize(frame))), frame, at);
}

const shown = ({ zoom, x, y, full }: Shown): Shown => ({ zoom, x, y, full });

/** A gesture that goes on from the fingers and the picture as they are now. */
const since = (state: ViewerState, gesture: Gesture, fingers: Finger[], more: Partial<Gesture> = {}): ViewerState =>
  ({ ...state, pull: 0, fingers, gesture: { ...gesture, ...more, from: shown(state), fingers } });

/** A change that no finger on the picture made. One that holds it goes on from there. */
function placed(state: ViewerState, change: Partial<Shown>, live = false): ViewerState {
  const next = { ...state, ...change, live };
  return next.gesture ? since(next, next.gesture, next.fingers) : next;
}

function drag(state: ViewerState, finger: Finger, frame: Frame): ViewerState {
  const { gesture } = state;
  if (!gesture || !state.fingers.some(({ id }) => id === finger.id)) return state;
  const fingers = state.fingers.map(known => known.id === finger.id ? finger : known);
  const [first, second] = fingers;
  const [was, other] = gesture.fingers;
  if (second && other) {
    const by = apart(first, second) / Math.max(1, apart(was, other));
    return { ...state, ...zoomTo(gesture.from, gesture.from.zoom * by, frame, between(was, other), between(first, second)), fingers, live: true };
  }
  const x = first.x - was.x, y = first.y - was.y;
  const moved = Math.hypot(x, y) >= STILL;
  const tap = gesture.tap && !moved;
  if (gesture.from.zoom > 1) {
    return { ...state, ...within({ zoom: gesture.from.zoom, x: gesture.from.x + x, y: gesture.from.y + y }, frame), fingers, live: true, gesture: { ...gesture, tap } };
  }
  const swipe = gesture.swipe === "maybe" && moved ? Math.abs(x) > Math.abs(y) ? "on" : "spent" : gesture.swipe;
  const beyond = x > 0 ? state.index === 0 : state.index === frame.count - 1;
  return { ...state, fingers, live: true, pull: swipe === "on" ? beyond ? x / 4 : x : 0, gesture: { ...gesture, swipe, tap } };
}

function up(state: ViewerState, finger: Finger, time: number, frame: Frame): ViewerState {
  const moved = drag(state, finger, frame);
  const { gesture } = moved;
  const fingers = moved.fingers.filter(({ id }) => id !== finger.id);
  if (!gesture || fingers.length === moved.fingers.length) return state;
  // The finger that stays moves the picture on from here.
  if (fingers.length) return since(moved, gesture, fingers);
  const done = { ...moved, pull: 0, live: false, fingers, gesture: null, tap: null };
  if (gesture.swipe === "on" && Math.abs(moved.pull) >= Math.min(SWIPE, frame.stage.width / 5)) return step(done, moved.pull < 0 ? 1 : -1, frame);
  if (!gesture.tap || time - gesture.time > TAP_TIME) return done;
  const before = state.tap;
  const second = before && gesture.time - before.time <= TAP_TIME && apart(before, finger) <= TAP_SPACE;
  return second ? { ...done, ...toggled(done, frame, finger) } : { ...done, tap: { x: finger.x, y: finger.y, time } };
}

function step(state: ViewerState, by: 1 | -1, { count }: Frame): ViewerState {
  const index = state.index + by;
  return index < 0 || index >= count ? state : startAt(index);
}

export function viewer(state: ViewerState, action: ViewerAction, frame: Frame): ViewerState {
  switch (action.type) {
    case "down": {
      const { finger, time, mouse } = action;
      const { gesture } = state;
      if (!gesture) {
        const origin = shown(state);
        return since(state, { origin, from: origin, fingers: [], time, swipe: mouse ? "spent" : "maybe", tap: !mouse }, [finger]);
      }
      // Two fingers are enough, and once there were two the gesture is neither a swipe nor a tap.
      return state.fingers.length > 1 ? state : since(state, gesture, [...state.fingers, finger], { swipe: "spent", tap: false });
    }
    case "drag": return drag(state, action.finger, frame);
    case "up": return up(state, action.finger, action.time, frame);
    case "cancel": return { ...state, ...state.gesture?.origin, pull: 0, live: false, fingers: [], gesture: null, tap: null };
    case "step": return step(state, action.by, frame);
    case "zoom": return placed(state, zoomTo(state, nextZoom(state.zoom, action.by), frame, MIDDLE));
    case "reset": return placed(state, WHOLE);
    case "toggle": return placed(state, toggled(state, frame, action.at));
    // One notch of a mouse's wheel counts a hundred or more, a trackpad's pinch a few at a time.
    case "wheel": return placed(state, action.ctrl ? zoomTo(state, state.zoom * Math.exp(clamp(-action.y, -30, 30) / 100), frame, action.at)
      : within({ zoom: state.zoom, x: state.x - action.x, y: state.y - action.y }, frame), true);
    case "move": return placed(state, within({ zoom: state.zoom, x: state.x + action.x, y: state.y + action.y }, frame));
    case "refit": return placed(state, within(state, frame));
  }
}
