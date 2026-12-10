// What the check reads from the project's checkout: the diff from the merge base to the head, the
// config on the base and the files on the head. The Action (main.ts) and the local command
// (src/local) both build it here, so both judge a diff the same way.
import { Effect } from "effect"
import { gitAt } from "../identifiers/checkout.js"
import { CheckError, type Environment } from "./program.js"
import { pythonComments } from "./python.js"
import { CONFIG_PATH } from "./rules.js"

export type CheckoutInputs = Pick<Environment, "diff" | "config" | "readFile" | "python">

const failure = (e: unknown) => new CheckError({ message: e instanceof Error ? e.message : String(e) })

// `base` is the PR's base commit (its tip), `head` the PR's head. Throws when git cannot read them.
export const fromCheckout = (base: string, head: string, cwd?: string): CheckoutInputs => {
  const mergeBase = gitAt(cwd, ["merge-base", base, head]).trim()
  const exists = gitAt(cwd, ["ls-tree", "--name-only", base, "--", CONFIG_PATH]).trim() !== ""
  return {
    diff: gitAt(cwd, ["diff", "-U0", "--no-color", "--no-ext-diff", "--no-renames", mergeBase, head]),
    config: exists ? gitAt(cwd, ["show", `${base}:${CONFIG_PATH}`]) : undefined,
    readFile: (path) => Effect.try({ try: () => gitAt(cwd, ["show", `${head}:${path}`]), catch: failure }),
    python: (files) => Effect.try({ try: () => pythonComments(files), catch: failure }),
  }
}
