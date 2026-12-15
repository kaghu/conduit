import { useLayout } from "@/store/layout";

export function MainArea() {
  const menuItem = useLayout((s) => s.menuItem);
  const text =
    menuItem === "issues" ? "Add a project to see its issues" : "Planner canvas comes later";
  return (
    <main className="selectable flex min-h-0 flex-1 items-center justify-center text-sm text-text-muted">
      <p>{text}</p>
    </main>
  );
}
