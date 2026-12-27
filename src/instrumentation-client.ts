import { announceNavigation } from "@/components/shell/navigation-start";

/** Next calls this as a navigation starts: a link, `router.push` and `replace`, Back and Forward. A refresh is none. */
export const onRouterTransitionStart: (href: string, navigateType: "push" | "replace" | "traverse") => void = announceNavigation;
