import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import { conduit } from "@/lib/conduit";
import type { TerminalEvent } from "@/lib/types";

export interface UseTerminalOptions {
  open: (
    cols: number,
    rows: number,
    onEvent: (e: TerminalEvent) => void,
  ) => Promise<string>;
  visible: boolean;
  /** Close the backend terminal when the view unmounts. Default true. */
  closeOnDispose?: boolean;
  onReady: (id: string) => void;
  onExit: () => void;
}

const THEME = {
  background: "#0f0f0f",
  foreground: "#e4e4e7",
  cursor: "#e4e4e7",
  selectionBackground: "#3f3f4680",
  black: "#18181b",
  red: "#ef4444",
  green: "#22c55e",
  yellow: "#eab308",
  blue: "#3b82f6",
  magenta: "#a855f7",
  cyan: "#06b6d4",
  white: "#e4e4e7",
  brightBlack: "#52525b",
  brightRed: "#f87171",
  brightGreen: "#4ade80",
  brightYellow: "#facc15",
  brightBlue: "#60a5fa",
  brightMagenta: "#c084fc",
  brightCyan: "#22d3ee",
  brightWhite: "#fafafa",
};

/** Writes and resizes race the process exit, so "not found" is expected and silent. */
function logUnlessNotFound(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (!/not found/i.test(msg)) console.error("terminal call failed", e);
}

export function useTerminal(opts: UseTerminalOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  /** Set by the mount effect; the visibility effect calls it. */
  const refitRef = useRef<() => void>(() => {});
  const focusRef = useRef<() => void>(() => {});

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let id: string | null = null;
    let lastCols = 0;
    let lastRows = 0;
    // Keystrokes (and terminal replies such as the ConPTY cursor-position
    // query answer) typed before the backend id resolves; flushed in order.
    const pending: string[] = [];
    // terminal_write is an async command; chain writes so they reach the PTY in order.
    let writeChain: Promise<void> = Promise.resolve();
    const send = (terminalId: string, data: string) => {
      writeChain = writeChain
        .then(() => conduit.terminal.write(terminalId, data))
        .catch(logUnlessNotFound);
    };

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: '"SF Mono", "Fira Code", "Cascadia Code", Menlo, monospace',
      theme: THEME,
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);

    // WebGL for speed; fall back to the DOM renderer on failure or context loss.
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      term.loadAddon(webgl);
    } catch {
      // keep default renderer
    }

    const isVisible = () => container.offsetWidth > 0 && container.offsetHeight > 0;

    const refit = () => {
      if (disposed || !isVisible()) return;
      try {
        fit.fit();
      } catch {
        return;
      }
      if (id && (term.cols !== lastCols || term.rows !== lastRows)) {
        lastCols = term.cols;
        lastRows = term.rows;
        conduit.terminal.resize(id, term.cols, term.rows).catch(logUnlessNotFound);
      }
    };
    refitRef.current = refit;
    focusRef.current = () => {
      if (isVisible()) term.focus();
    };

    if (isVisible()) {
      try {
        fit.fit();
      } catch {
        // use default size
      }
    }

    term.onData((data) => {
      if (disposed) return;
      if (id) send(id, data);
      else pending.push(data);
    });

    const onEvent = (e: TerminalEvent) => {
      if (disposed) return;
      if (e.kind === "data") {
        term.write(e.data);
      } else {
        term.write("\r\n[Process exited]\r\n");
        optsRef.current.onExit();
      }
    };

    const openCols = term.cols;
    const openRows = term.rows;
    optsRef.current
      .open(openCols, openRows, onEvent)
      .then((newId) => {
        if (disposed) {
          if (optsRef.current.closeOnDispose !== false) {
            conduit.terminal.close(newId).catch(() => {});
          }
          return;
        }
        id = newId;
        lastCols = openCols;
        lastRows = openRows;
        if (pending.length > 0) send(newId, pending.splice(0).join(""));
        optsRef.current.onReady(newId);
        refit();
      })
      .catch((err: unknown) => {
        if (disposed) return;
        term.write(`\r\n[Failed to start: ${err instanceof Error ? err.message : String(err)}]\r\n`);
        optsRef.current.onExit();
      });

    const observer = new ResizeObserver(refit);
    observer.observe(container);

    return () => {
      disposed = true;
      observer.disconnect();
      refitRef.current = () => {};
      focusRef.current = () => {};
      term.dispose();
      if (id && optsRef.current.closeOnDispose !== false) {
        conduit.terminal.close(id).catch(() => {});
      }
    };
  }, []);

  // Refit and focus when becoming visible (tab activated, panel expanded).
  useEffect(() => {
    if (!opts.visible) return;
    const raf = requestAnimationFrame(() => {
      refitRef.current();
      focusRef.current();
    });
    return () => cancelAnimationFrame(raf);
  }, [opts.visible]);

  return containerRef;
}
