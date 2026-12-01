/** Shared publish gate for the workflow and publish-npm.mjs. */

export function shouldPublish({ eventName, ref, dryRun }) {
  const tagged = typeof ref === 'string' && ref.startsWith('refs/tags/v')
  if (!tagged) return false
  if (eventName === 'workflow_dispatch' && dryRun) return false
  return eventName === 'push' || eventName === 'workflow_dispatch'
}

export function tagVersion(ref) {
  if (typeof ref !== 'string' || !ref.startsWith('refs/tags/v')) return ''
  return ref.slice('refs/tags/v'.length)
}
