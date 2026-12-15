import { conduit } from "@/lib/conduit";

/** If no frame arrives (a hidden window may not paint), show it anyway after this long. */
const FALLBACK_MS = 100;

/** Show the (initially hidden) window once the first frame has painted. */
export function revealWindow(): void {
  let done = false;
  const show = () => {
    if (done) return;
    done = true;
    conduit.app.showWindow().catch((e: unknown) => console.error("show window failed", e));
  };
  requestAnimationFrame(show);
  setTimeout(show, FALLBACK_MS);
}
