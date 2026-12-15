import { LeftSidebar } from "./LeftSidebar";
import { MainArea } from "./MainArea";
import { ResizeHandle } from "./ResizeHandle";
import { RightSidebar } from "./RightSidebar";
import { TerminalPanel } from "./TerminalPanel";
import { TopBar } from "./TopBar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { useLayout } from "@/store/layout";

interface Props {
  onSettingsClick: () => void;
  onAddAccount: () => void;
  onManageAccounts: () => void;
}

export function AppShell({ onSettingsClick, onAddAccount, onManageAccounts }: Props) {
  const { leftWidth, rightWidth } = useLayout((s) => s.ui);
  const setLeftWidth = useLayout((s) => s.setLeftWidth);
  const setRightWidth = useLayout((s) => s.setRightWidth);

  return (
    <div className="flex h-full w-full flex-col bg-sidebar text-text-primary">
      <TopBar />
      <SidebarProvider
        className="min-h-0 flex-1"
        style={{ "--sidebar-width": `${leftWidth}px` } as React.CSSProperties}
      >
        <div className="relative flex min-h-0 shrink-0">
          <LeftSidebar
            onSettingsClick={onSettingsClick}
            onAddAccount={onAddAccount}
            onManageAccounts={onManageAccounts}
          />
          <ResizeHandle
            orientation="vertical"
            label="Resize left sidebar"
            value={leftWidth}
            onChange={setLeftWidth}
            className="right-0 translate-x-1/2"
          />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1">
          <div className="mb-2 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <MainArea />
            <TerminalPanel />
          </div>
          <div className="relative min-h-0 shrink-0" style={{ width: rightWidth }}>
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
      </SidebarProvider>
    </div>
  );
}
