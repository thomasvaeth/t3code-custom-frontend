import type { ReactNode } from "react";

/** The New label from T3 Code's model picker. */
export function NewLabel({ children }: { readonly children: ReactNode }) {
  return (
    <span className="shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px text-3xs font-bold uppercase leading-none tracking-wide text-update-foreground">
      {children}
    </span>
  );
}
