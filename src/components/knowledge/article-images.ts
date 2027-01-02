import type { ViewerImage } from "./image-viewer";

/**
 * The class around one rendered document, and around the parts a search preview renders one document in. The pictures
 * inside it are the ones the viewer steps through (docs/superpowers/specs/2027-01-01-image-rows-and-viewer-design.md §6).
 */
export const ARTICLE = "kh-article";

/** What each picture's button opens. It is kept here, so that the page says an address only where it shows it. */
const opens = new WeakMap<Element, ViewerImage>();
export const enlarges = (image: ViewerImage) => (button: HTMLElement | null) => { if (button) opens.set(button, image); };

export type ArticleImages = { images: ViewerImage[]; start: number; buttons: HTMLElement[] };

/** The pictures of the article this one's button stands in, as they are on the page now, in reading order. */
export function articleImages(button: HTMLElement): ArticleImages {
  let article = button.closest(`.${ARTICLE}`);
  for (let around = article; around; around = around.parentElement?.closest(`.${ARTICLE}`) ?? null) article = around;
  // A blocked, broken or linked picture has no button. One in a closed toggle has, but nobody could be returned to it.
  const buttons = [...article?.querySelectorAll("button") ?? [button]].filter(found => opens.has(found) && !found.closest("details:not([open])"));
  return { buttons, start: buttons.indexOf(button as HTMLButtonElement), images: buttons.map(found => opens.get(found)!) };
}
