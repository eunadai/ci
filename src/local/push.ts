// git writes `<local ref> <local sha> <remote ref> <remote sha>` per ref on the hook's stdin.
// Check the local sha, never HEAD, and tell a branch by the destination: the source may be a sha.
export interface PushedBranch {
  readonly sha: string
  readonly branch: string
}

const ZERO = /^0+$/

export const branchesToCheck = (stdin: string): ReadonlyArray<PushedBranch> =>
  stdin.split("\n").flatMap((line) => {
    const [, localSha = "", remoteRef = ""] = line.trim().split(/\s+/)
    // Tags are not PRs; an all-zero local sha deletes the remote branch.
    if (!remoteRef.startsWith("refs/heads/") || localSha === "" || ZERO.test(localSha)) return []
    return [{ sha: localSha, branch: remoteRef.slice("refs/heads/".length) }]
  })
