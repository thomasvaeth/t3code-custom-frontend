import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import type { HandoffBriefRequest, PreparedHandoffBrief } from "../hooks/useCrewHandoffs";

interface HandoffBriefDialogProps {
  readonly request: HandoffBriefRequest;
  readonly close: () => void;
  readonly prepare: (
    thread: HandoffBriefRequest["thread"],
    destination: ScopedThreadRef,
    brief: string,
  ) => Promise<PreparedHandoffBrief>;
  readonly send: (handoff: PreparedHandoffBrief) => Promise<void>;
}

export function HandoffBriefDialog({ request, close, prepare, send }: HandoffBriefDialogProps) {
  const gt = useGT();
  const messages = useMessages();
  const destinationId = useId();
  const briefId = useId();
  const briefInput = useRef<HTMLTextAreaElement>(null);
  const destinationInput = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const [destinationKey, setDestinationKey] = useState<string | null>(() =>
    request.destinations.length === 1 ? scopedThreadKey(request.destinations[0]!.ref) : null,
  );
  const [brief, setBrief] = useState("");
  // Set once the thread is assigned. From then on, a retry only sends the brief again.
  const [prepared, setPrepared] = useState<PreparedHandoffBrief | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const destination = request.destinations.find(
    ({ ref }) => scopedThreadKey(ref) === destinationKey,
  );
  const locked = busy || prepared !== null;

  async function submit() {
    if (inFlight.current || !destination || !brief.trim()) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let handoff = prepared;
    try {
      if (!handoff) {
        handoff = await prepare(request.thread, destination.ref, brief);
        setPrepared(handoff);
      }
      await send(handoff);
      close();
    } catch (cause) {
      setError(thrownErrorMessage(cause, messages) ?? gt`Could not complete the handoff.`);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !inFlight.current) close();
      }}
    >
      <DialogPopup
        initialFocus={request.destinations.length === 1 ? briefInput : destinationInput}
        showCloseButton={!busy}
        className="max-w-md"
      >
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Hand off with a brief`}</DialogTitle>
            <DialogDescription>{gt`Assign the work thread and send its link with your brief.`}</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <dl className="grid gap-1.5">
              <dt className="text-sm font-medium">{gt`Work thread`}</dt>
              <dd className="text-sm break-words">{request.thread.title}</dd>
            </dl>
            <div className="grid gap-1.5">
              <Label htmlFor={destinationId}>{gt`Receiving agent`}</Label>
              <Select value={destinationKey} onValueChange={setDestinationKey} disabled={locked}>
                <SelectTrigger id={destinationId} ref={destinationInput}>
                  <SelectValue placeholder={gt`Choose an agent`}>
                    {destination && (
                      <span className="truncate">
                        {destination.label}
                        {destination.detail && (
                          <span className="text-muted-foreground"> · {destination.detail}</span>
                        )}
                      </span>
                    )}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {request.destinations.map(({ ref, label, detail }) => {
                    const key = scopedThreadKey(ref);
                    return (
                      <SelectItem key={key} value={key}>
                        {label}
                        {detail && <span className="text-muted-foreground"> · {detail}</span>}
                      </SelectItem>
                    );
                  })}
                </SelectPopup>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={briefId}>{gt`Brief`}</Label>
              <Textarea
                id={briefId}
                ref={briefInput}
                value={brief}
                onChange={(event) => setBrief(event.target.value)}
                placeholder={gt`What should the receiving agent do next?`}
                rows={4}
                readOnly={locked}
              />
            </div>
            {error && (
              <div role="alert" className="space-y-1 text-sm text-destructive">
                {prepared && (
                  <p>{gt`The thread is assigned. T3 Code could not confirm delivery of the brief.`}</p>
                )}
                <p>{error}</p>
              </div>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              {prepared ? gt`Close` : gt`Cancel`}
            </Button>
            <Button type="submit" disabled={busy || !destination || !brief.trim()}>
              {busy ? gt`Sending…` : prepared ? gt`Retry send` : gt`Send brief`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
