import { LeftMenu } from "./LeftMenu";
import { MainArea } from "./MainArea";
import { ResizeHandle } from "./ResizeHandle";
import { RightSidebar } from "./RightSidebar";
import { TerminalPanel } from "./TerminalPanel";
import { TopBar } from "./TopBar";
import { useLayout } from "@/store/layout";

export function AppShell({ onAccountsClick }: { onAccountsClick?: () => void }) {
  const { leftWidth, rightWidth } = useLayout((s) => s.ui);
  const setLeftWidth = useLayout((s) => s.setLeftWidth);
  const setRightWidth = useLayout((s) => s.setRightWidth);

  return (
    <div
      className="grid h-full w-full grid-rows-[auto_minmax(0,1fr)] bg-surface text-text-primary"
      style={{ gridTemplateColumns: `${leftWidth}px minmax(0, 1fr) ${rightWidth}px` }}
    >
      <div className="col-span-3">
        <TopBar onAccountsClick={onAccountsClick} />
      </div>
      <div className="relative min-h-0 border-r border-chrome-border bg-chrome">
        <LeftMenu />
        <ResizeHandle
          orientation="vertical"
          label="Resize left sidebar"
          value={leftWidth}
          onChange={setLeftWidth}
          className="right-0 translate-x-1/2"
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-col">
        <MainArea />
        <TerminalPanel />
      </div>
      <div className="relative min-h-0 border-l border-chrome-border bg-chrome">
        <RightSidebar />
        <ResizeHandle
          orientation="vertical"
          label="Resize right sidebar"
          value={rightWidth}
          onChange={setRightWidth}
          invert
          className="left-0 -translate-x-1/2"
        />
      </div>
    </div>
  );
}
