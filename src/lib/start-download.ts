/** Fetches a file the server answers as an attachment: the page stays, and the browser saves it. */
export function startDownload(href: string): void {
  window.location.assign(href);
}
