import { useGT } from "gt-react";

import { SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import { Switch } from "~/components/ui/switch";
import { useSidebarSectionsEnabled } from "./useSidebarSections";

export function SidebarSectionsSettingsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const setting = searchableSetting("sidebar-section-headings");
  const [enabled, setEnabled] = useSidebarSectionsEnabled();

  return (
    <SettingsRow
      {...setting}
      devicePreference
      description={gt`Show a collapsible Threads or Projects heading in the sidebar.`}
      control={<Switch checked={enabled} onCheckedChange={setEnabled} aria-label={setting.title} />}
    />
  );
}
