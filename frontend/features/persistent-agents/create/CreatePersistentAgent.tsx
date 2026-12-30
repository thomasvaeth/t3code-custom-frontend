import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Dialog, DialogTrigger } from "~/components/ui/dialog";
import { AgentForm, type AgentProps } from "./AgentForm";
import type { UnfinishedAgent } from "./useCreateAgent";

export function CreatePersistentAgent(props: AgentProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unfinished, setUnfinished] = useState<UnfinishedAgent | null>(null);
  const label = unfinished ? gt`Finish agent setup` : gt`Add agent`;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
    >
      <DialogTrigger
        render={<Button type="button" size="icon-tiny" variant="ghost-muted" />}
        aria-label={label}
        title={label}
      >
        <PlusIcon aria-hidden />
      </DialogTrigger>
      {/* A form whose agent is unfinished outlives the closed dialog, so the retry isn't lost. */}
      {(open || unfinished) && (
        <AgentForm
          {...props}
          title={label}
          busy={busy}
          setBusy={setBusy}
          unfinished={unfinished}
          setUnfinished={setUnfinished}
          close={() => setOpen(false)}
        />
      )}
    </Dialog>
  );
}
