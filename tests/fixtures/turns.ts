/** How often somebody else's request would have got the server's one thread while `work` ran. */
export async function turnsDuring(work: () => Promise<unknown>): Promise<number> {
  let turns = 0;
  let done = false;
  setImmediate(function turn() {
    if (done) return;
    turns += 1;
    setImmediate(turn);
  });
  await work();
  done = true;
  return turns;
}
