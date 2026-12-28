import type { PermissionOptionKind, RequestPermissionRequest, RequestPermissionResponse } from '@agentclientprotocol/sdk'
import { resolve, sep } from 'node:path'

/**
 * Answers an agent's permission request: yes inside `roots`, no outside.
 * This only keeps agents moving. The operating system does the enforcing, so a
 * request that names no paths is allowed.
 */
export function decidePermission(request: RequestPermissionRequest, roots: string[]):
  { response: RequestPermissionResponse; refused: string | null } {
  const refused = pathsIn(request).find((path) => !isInside(path, roots)) ?? null
  const wanted: PermissionOptionKind[] = refused === null ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always']
  const option = wanted.map((kind) => request.options.find((o) => o.kind === kind)).find(Boolean)
  return {
    response: { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } },
    refused,
  }
}

function pathsIn({ toolCall }: RequestPermissionRequest): string[] {
  return [
    ...(toolCall.locations ?? []).map((location) => location.path),
    ...(toolCall.content ?? []).flatMap((content) => (content.type === 'diff' ? [content.path] : [])),
  ]
}

function isInside(path: string, roots: string[]): boolean {
  // The first root is the working copy, where the agent runs.
  const full = resolve(roots[0] ?? sep, path)
  return roots.some((root) => full === root || full.startsWith(root + sep))
}
