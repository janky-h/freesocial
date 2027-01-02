import { video } from '../../../features/video'
import { social } from '../../../features/social'
import { agentOps } from '../../../features/social/engine'
import { work } from '../../../features/work'
import { workspaces } from '../../../features/workspaces'
import { studio } from '../../../features/studio'
import { delivery } from '../../../features/delivery'
import { media } from '../../../features/media'
import { content } from '../../../features/content'
import { setup } from '../../../features/setup'
import { modelOps } from '../../../features/providers'
import { playbookOps } from '../../../features/playbook'
import { campaignOps } from '../../../features/campaigns'
import { assetsOps } from '../../../features/assets'
import { triageOps } from '../../../features/triage'
import { analyticsOps } from '../../../features/analytics'
import { requireThat } from '../core/storage'
export function register<const T extends readonly object[]>(...modules: T) {
  const map = Object.create(null)
  for (const group of modules)
    for (const [name, op] of Object.entries(group)) {
      requireThat(!Object.hasOwn(map, name))
      map[name] = op
    }
  return map as UnionToIntersection<T[number]>
}
type UnionToIntersection<U> = (U extends unknown ? (arg: U) => void : never) extends (
  arg: infer I
) => void
  ? I
  : never
export const commands = register(
  workspaces,
  studio,
  delivery,
  media,
  video,
  content,
  setup,
  modelOps,
  work,
  social,
  agentOps,
  playbookOps,
  campaignOps,
  assetsOps,
  triageOps,
  analyticsOps
)
