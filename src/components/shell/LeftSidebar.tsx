import { ListTodo, Map as MapIcon, Settings, SquareTerminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLayout, type MenuItem } from "@/store/layout";
import { UserMenu } from "./UserMenu";

const ITEMS: { id: MenuItem; label: string; icon: typeof ListTodo }[] = [
  { id: "issues", label: "Issues", icon: ListTodo },
  { id: "planner", label: "Planner", icon: MapIcon },
];

function IconButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          className="text-sidebar-foreground hover:bg-sidebar-accent aria-pressed:bg-sidebar-accent aria-pressed:text-sidebar-accent-foreground"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

export function LeftSidebar({
  onSettingsClick,
  onAddAccount,
  onManageAccounts,
}: {
  onSettingsClick: () => void;
  onAddAccount: () => void;
  onManageAccounts: () => void;
}) {
  const menuItem = useLayout((s) => s.menuItem);
  const selectMenu = useLayout((s) => s.selectMenu);
  const terminalOpen = useLayout((s) => !s.ui.terminalCollapsed);
  const toggleTerminal = useLayout((s) => s.toggleTerminal);

  return (
    <Sidebar collapsible="none">
      <SidebarContent>
        <nav aria-label="Main menu" className="p-2">
          <SidebarMenu>
            {ITEMS.map((item) => (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton
                  isActive={menuItem === item.id}
                  aria-current={menuItem === item.id ? "page" : undefined}
                  onClick={() => selectMenu(item.id)}
                >
                  <item.icon />
                  <span>{item.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter className="flex-row items-stretch gap-1 p-2">
        <UserMenu onAddAccount={onAddAccount} onManageAccounts={onManageAccounts} />
        <div className="flex flex-col">
          <IconButton label="Terminal" pressed={terminalOpen} onClick={toggleTerminal}>
            <SquareTerminal />
          </IconButton>
          <IconButton label="Settings" onClick={onSettingsClick}>
            <Settings />
          </IconButton>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
