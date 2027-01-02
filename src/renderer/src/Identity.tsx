import { platforms, providers, modelMarks, toolMarks, type Mark } from '../../shared/catalog'
import type { Account, Profile } from '../../shared/types'
import { state, t } from './state'
import logo from './dsphere.png'
export function DS() {
  return <img className="mark" alt="" src={logo} />
}
export function Logo({ mark }: { mark: Mark }) {
  return (
    <svg className="mark" viewBox="0 0 24 24" fill={mark.color} fillRule="evenodd" aria-hidden>
      {mark.paths ? (
        mark.paths.map((d, i) => <path key={i} d={d} />)
      ) : (
        <>
          <rect width="24" height="24" rx="6" />
          <text x="12" y="16" fontSize="10" fill="white" textAnchor="middle">
            {mark.monogram}
          </text>
        </>
      )}
    </svg>
  )
}
export function AccountName({
  account,
  platform,
  handle = false
}: {
  account?: Account
  platform?: string
  handle?: boolean
}) {
  const locale = state((s) => s.data!.locale)
  const p = platforms.find((x) => x.id === (account?.platform || platform))!
  return (
    <span className="identity" title={p.name[locale]}>
      <Logo mark={{ color: p.logo.color, paths: [p.logo.path] }} />
      <bdi>{account ? (handle ? account.handle : account.label) : p.name[locale]}</bdi>
    </span>
  )
}
export function Tool({ item }: { item: { logo: string; name: string } }) {
  return (
    <span className="identity">
      <Logo mark={toolMarks[item.logo]} />
      {item.name}
    </span>
  )
}
export function Model({ model, provider, icon }: { model?: string; provider: string; icon?: string }) {
  const locale = state((s) => s.data!.locale)
  const p = providers.find((p) => p.id === provider)
  const mark =
    provider === 'seedance' || provider === 'seedream'
      ? provider
      : icon || p?.profiles.flatMap((r) => r.models).find((m) => m.id === model)?.logo || p?.logo
  return (
    <span className="identity">
      <Logo
        mark={mark ? modelMarks[mark] : { color: '#7351c5', monogram: (model || 'AI').slice(0, 2) }}
      />
      <bdi>{model || p?.name[locale] || t('Custom', '自定义')}</bdi>
    </span>
  )
}
const localModelIcons = new Map(
  providers.flatMap((p) =>
    p.profiles.flatMap((region) => region.models.map((m) => [m.id, m.logo] as const))
  )
)
export function LocalModel({ id, name = id }: { id: string; name?: string }) {
  return <Model model={name} provider="" icon={localModelIcons.get(id)} />
}
export function ProfileName({ p }: { p: Profile }) {
  return (
    <span className="stack">
      <Model model={p.model} provider={p.provider} />
      <small>{new URL(p.baseUrl).hostname}</small>
    </span>
  )
}
