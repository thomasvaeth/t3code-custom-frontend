import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  CircleIcon,
  CircleSlashIcon,
} from "lucide-react";

import {
  CircleAlertFilledIcon,
  CircleHelpFilledIcon,
  ShieldAlertFilledIcon,
} from "~/components/Icons";
import { cn } from "~/lib/utils";
import type { SideThread } from "./sideThreads";

// As in T3 Code's thread rows, but finished ones are gray so that the others stand out.
const ICONS = {
  idle: [CircleIcon, "text-icon-muted"],
  pending: [CircleDashedIcon, "text-info-foreground"],
  running: [CircleDashedIcon, "text-info-foreground"],
  waiting: [CircleDotDashedIcon, "text-muted-foreground"],
  completed: [CircleCheckIcon, "text-icon-muted"],
  failed: [CircleAlertFilledIcon, "text-error-foreground"],
  cancelled: [CircleSlashIcon, "text-icon-muted"],
  interrupted: [CircleSlashIcon, "text-icon-muted"],
  approval: [ShieldAlertFilledIcon, "text-warning-foreground"],
  user_input: [CircleHelpFilledIcon, "text-indigo-600 dark:text-indigo-300"],
} as const;

export function SideThreadStatusIcon({ status, request }: Pick<SideThread, "status" | "request">) {
  const [Icon, className] = ICONS[request ?? status];
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", className)} />;
}
