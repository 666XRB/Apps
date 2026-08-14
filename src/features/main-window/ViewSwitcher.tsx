/**
 * ViewSwitcher - 网格/列表切换器
 */
import { useSettingsStore } from "../../stores/useSettingsStore";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import type { ViewMode } from "../../types/settings";

export function ViewSwitcher() {
  const { settings, update } = useSettingsStore();

  return (
    <SegmentedControl<ViewMode>
      value={settings.appearance.viewMode}
      onChange={(v) =>
        update({
          appearance: { ...settings.appearance, viewMode: v },
        })
      }
      segments={[
        { value: "grid", label: <GridIcon /> },
        { value: "list", label: <ListIcon /> },
      ]}
    />
  );
}

function GridIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor">
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="5" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
      <rect x="9" y="9" width="5" height="5" rx="1" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor">
      <rect x="2" y="3" width="12" height="2" rx="1" />
      <rect x="2" y="7" width="12" height="2" rx="1" />
      <rect x="2" y="11" width="12" height="2" rx="1" />
    </svg>
  );
}
