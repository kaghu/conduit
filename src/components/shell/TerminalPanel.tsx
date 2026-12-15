import { useEffect } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResizeHandle } from "./ResizeHandle";
import { useLayout } from "@/store/layout";
import { useTerminals } from "@/store/terminals";
import { TerminalView } from "@/components/terminal/TerminalView";
import { cn } from "@/lib/utils";

export function TerminalPanel() {
  const { terminalHeight, terminalCollapsed } = useLayout((s) => s.ui);
  const setTerminalHeight = useLayout((s) => s.setTerminalHeight);
  const closeTerminal = useLayout((s) => s.closeTerminal);
  const tabs = useTerminals((s) => s.tabs);
  const activeId = useTerminals((s) => s.activeId);
  const add = useTerminals((s) => s.add);
  const close = useTerminals((s) => s.close);
  const setActive = useTerminals((s) => s.setActive);

  // Opening the panel with no shells starts one.
  useEffect(() => {
    if (!terminalCollapsed && useTerminals.getState().tabs.length === 0) add({ kind: "shell" });
  }, [terminalCollapsed, add]);

  return (
    // Hidden, never unmounted: unmounting a TerminalView closes its shell.
    <div hidden={terminalCollapsed} className="relative flex shrink-0 flex-col border-t border-border">
      {!terminalCollapsed && (
        <ResizeHandle
          orientation="horizontal"
          label="Resize terminal"
          value={terminalHeight}
          onChange={setTerminalHeight}
          invert
          className="top-0 -translate-y-1/2"
        />
      )}
      <div className="tab-bar flex items-center">
        <div role="tablist" aria-label="Terminals" className="flex min-w-0 flex-1 items-center">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className={cn("flex items-center", tab.id !== activeId && "opacity-70", tab.exited && "opacity-40")}
            >
              <Button
                variant="ghost"
                size="xs"
                role="tab"
                aria-selected={tab.id === activeId}
                onClick={() => setActive(tab.id)}
              >
                {tab.title}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={`Close ${tab.title}`}
                onClick={() => close(tab.id)}
              >
                ×
              </Button>
            </div>
          ))}
          <Button variant="ghost" size="xs" aria-label="New shell" onClick={() => add({ kind: "shell" })}>
            +
          </Button>
        </div>
        <Button variant="ghost" size="icon-xs" aria-label="Close terminal" onClick={closeTerminal}>
          <X />
        </Button>
      </div>
      <section
        role="region"
        aria-label="Terminal"
        hidden={terminalCollapsed}
        className="bg-terminal"
        style={{ height: terminalHeight }}
      >
        {tabs.map((tab) => (
          <TerminalView key={tab.id} tab={tab} visible={!terminalCollapsed && tab.id === activeId} />
        ))}
      </section>
    </div>
  );
}
