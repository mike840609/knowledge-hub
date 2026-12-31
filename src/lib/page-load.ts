/** A browser asks for HTML only when it loads a document; `fetch`, client navigations and beacons do not. */
export const isPageLoad = (headers: Pick<Headers, "get">) => headers.get("accept")?.includes("text/html") ?? false;
