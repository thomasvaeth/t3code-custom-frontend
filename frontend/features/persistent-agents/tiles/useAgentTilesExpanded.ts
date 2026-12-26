import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export function useAgentTilesExpanded() {
  const [expanded, setExpanded] = useLocalStorage(
    "t3code:sidebar:agents-expanded",
    true,
    Schema.Boolean,
  );
  return [expanded, () => setExpanded((value) => !value)] as const;
}
