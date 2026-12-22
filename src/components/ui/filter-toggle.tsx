import type { InputHTMLAttributes, ReactNode } from "react";
import { buttonClasses } from "./button";

/**
 * One condition that narrows the list below it: does it hold, or not.
 *
 * Drawn as a `quiet` button, and as `soft` while it is on. Underneath it is a native checkbox, so it
 * also works in a plain GET form without JavaScript (Updates), where an `aria-pressed` button could
 * not. `count` is how many items it would leave; zero is not worth saying.
 */
export function FilterToggle({ children, count = 0, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & { children: ReactNode; count?: number }) {
  return (
    <label
      className={buttonClasses({
        variant: "quiet",
        className:
          "relative cursor-pointer select-none has-[:checked]:border-transparent has-[:checked]:bg-kh-bg-selected has-[:checked]:text-kh-selected-text has-[:checked]:hover:bg-kh-highlight has-[:checked]:hover:text-kh-selected-text has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-kh-focus",
      })}
    >
      <input type="checkbox" className="sr-only" {...props} />
      {children}
      {count > 0 ? <span className="tabular-nums"> {count}</span> : null}
    </label>
  );
}
