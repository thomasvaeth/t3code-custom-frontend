import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  CircleIcon,
  CircleSlashIcon,
} from "lucide-react";

import {
  CircleAlertFilledIcon,
  CircleCheckFilledIcon,
  CircleHelpFilledIcon,
  ShieldAlertFilledIcon,
} from "~/components/Icons";
import { cn } from "~/lib/utils";
import type { SideThread } from "./sideThreads";

// As in T3 Code's thread rows, but finished ones are gray so that the others stand out. `done` is a
// side chat that finished and wasn't opened yet.
const ICONS = {
  idle: [CircleIcon, "text-icon-muted"],
  pending: [CircleDashedIcon, "text-info-foreground"],
  running: [CircleDashedIcon, "text-info-foreground"],
  waiting: [CircleDotDashedIcon, "text-muted-foreground"],
  completed: [CircleCheckIcon, "text-icon-muted"],
  done: [CircleCheckFilledIcon, "text-success-foreground"],
  failed: [CircleAlertFilledIcon, "text-error-foreground"],
  limited: [CircleAlertFilledIcon, "text-warning-foreground"],
  cancelled: [CircleSlashIcon, "text-icon-muted"],
  interrupted: [CircleSlashIcon, "text-icon-muted"],
  approval: [ShieldAlertFilledIcon, "text-warning-foreground"],
  user_input: [CircleHelpFilledIcon, "text-indigo-600 dark:text-indigo-300"],
} as const;

export function SideThreadStatusIcon({
  status,
  request,
  result,
}: Pick<SideThread, "status" | "request" | "result">) {
  const [Icon, className] = ICONS[request ?? result ?? status];
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", className)} />;
}
