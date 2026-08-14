/**
 * ProjectGrid - 网格/列表视图容器
 */
import type { AppItem } from "../../types/app-item";
import { ProjectCard } from "./ProjectCard";
import { ProjectListItem } from "./ProjectListItem";
import { useSettingsStore } from "../../stores/useSettingsStore";

interface ProjectGridProps {
  items: AppItem[];
  onLaunch: (item: AppItem) => void;
  onContextMenu: (e: React.MouseEvent, item: AppItem) => void;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}

export function ProjectGrid({
  items,
  onLaunch,
  onContextMenu,
  selectedId,
  onSelect,
}: ProjectGridProps) {
  const { settings } = useSettingsStore();

  if (settings.appearance.viewMode === "list") {
    return (
      <div className="flex flex-col gap-0.5">
        {items.map((p) => (
          <ProjectListItem
            key={p.id}
            item={p}
            onLaunch={onLaunch}
            onContextMenu={onContextMenu}
            selected={selectedId === p.id}
            onSelect={onSelect}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className="grid gap-3"
      style={{
        gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
      }}
    >
      {items.map((p) => (
        <ProjectCard
          key={p.id}
          item={p}
          onLaunch={onLaunch}
          onContextMenu={onContextMenu}
          selected={selectedId === p.id}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
