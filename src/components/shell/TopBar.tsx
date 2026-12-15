import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TopBar({ onAccountsClick }: { onAccountsClick?: () => void }) {
  return (
    <header className="titlebar-macos-padding flex items-center gap-2 border-b border-chrome-border bg-chrome px-4 py-2">
      <Button variant="outline" size="sm">
        No projects
      </Button>
      <Input
        type="search"
        aria-label="Search"
        placeholder="Search"
        disabled
        className="h-8 max-w-sm flex-1"
      />
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onAccountsClick}>
          Accounts
        </Button>
        <span title="Coming in Boards">
          <Button size="sm" disabled>
            Connect board
          </Button>
        </span>
      </div>
    </header>
  );
}
