import { expect, it } from "vite-plus/test";

import { headerValue } from "./skillFiles";

it.each([
  {
    name: "plain",
    lines: ["description: Reads a diff: line by line"],
    expected: "Reads a diff: line by line",
  },
  { name: "in quotes", lines: ['description: "Reads a diff"'], expected: "Reads a diff" },
  { name: "with a comment", lines: ["description: Reads a diff # ours"], expected: "Reads a diff" },
  {
    name: "in quotes, with a comment",
    lines: ['description: "Reads issue #12" # "ours"'],
    expected: "Reads issue #12",
  },
  {
    name: "on several lines",
    lines: ["description: >-", "  Reads issue #12,", "  then asks.", "license: MIT"],
    expected: "Reads issue #12, then asks.",
  },
  { name: "empty", lines: ["description:"], expected: undefined },
  { name: "missing", lines: ["short-description: Reads"], expected: undefined },
])("reads a skill's description: $name", ({ lines, expected }) => {
  for (const newline of ["\n", "\r\n"]) {
    const file = ["---", "name: review", ...lines, "---", "description: not this one", ""];
    expect(headerValue(file.join(newline), "description")).toBe(expected);
  }
});
