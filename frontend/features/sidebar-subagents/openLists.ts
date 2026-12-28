import { create } from "zustand";

/** How much of an open list shows. Lists that aren't open have no entry. */
type OpenList = "first" | "all";

interface OpenListsStore {
  readonly lists: ReadonlyMap<string, OpenList>;
  readonly setList: (threadKey: string, list: OpenList | null) => void;
}

/** Kept outside the rows, which T3 Code unmounts while their section is collapsed. */
export const useOpenLists = create<OpenListsStore>((set) => ({
  lists: new Map(),
  setList: (threadKey, list) =>
    set((state) => {
      const lists = new Map(state.lists);
      if (list === null) lists.delete(threadKey);
      else lists.set(threadKey, list);
      return { lists };
    }),
}));
