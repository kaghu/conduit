import { cn } from "@/lib/utils";
import { useLayout, type MenuItem } from "@/store/layout";

const ITEMS: { id: MenuItem; label: string }[] = [
  { id: "issues", label: "Issues" },
  { id: "planner", label: "Planner" },
];

export function LeftMenu() {
  const menuItem = useLayout((s) => s.menuItem);
  const selectMenu = useLayout((s) => s.selectMenu);
  return (
    <nav aria-label="Main menu" className="flex flex-col gap-1 p-2">
      {ITEMS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-current={menuItem === item.id ? "page" : undefined}
          onClick={() => selectMenu(item.id)}
          className={cn(
            "rounded-md px-3 py-1.5 text-left text-sm text-text-secondary hover:bg-chrome-hover",
            menuItem === item.id && "bg-chrome-active font-medium text-text-primary",
          )}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
