import { expect, it } from "vite-plus/test";

import { headerValue } from "./skillFiles";

it.each([
  {
    name: "plain",
    lines: ["description: Reads a diff: line by line"],
    expected: "Reads a diff: line by line",
  },
  { name: "with a comment", lines: ["description: Reads a diff # ours"], expected: "Reads a diff" },
  {
    name: "in double quotes, with a comment",
    lines: [String.raw`description: "Reads \"issue #12\"" # "ours"`],
    expected: 'Reads "issue #12"',
  },
  {
    name: "in single quotes",
    lines: ["description: 'Doesn''t read the team''s issues'"],
    expected: "Doesn't read the team's issues",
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
