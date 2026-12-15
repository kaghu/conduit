import { useTerminal } from "@/hooks/useTerminal";
import { conduit } from "@/lib/conduit";
import { useTerminals, type TerminalTab } from "@/store/terminals";

interface Props {
  tab: TerminalTab;
  /** True when this tab is active and the panel is expanded. */
  visible: boolean;
}

export function TerminalView({ tab, visible }: Props) {
  const ref = useTerminal({
    open: tab.open ?? conduit.terminal.open,
    visible,
    closeOnDispose: !tab.external,
    onReady: (terminalId) => useTerminals.getState().setTerminalId(tab.id, terminalId),
    onExit: () => useTerminals.getState().markExited(tab.id),
  });
  return <div ref={ref} className="h-full w-full bg-terminal" hidden={!visible} />;
}
