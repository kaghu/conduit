import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TopBar() {
  return (
    <header
      data-tauri-drag-region
      className="titlebar-macos-padding flex shrink-0 items-center gap-2 bg-sidebar px-4 py-2"
    >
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
    </header>
  );
}
