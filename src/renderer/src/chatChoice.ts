import { useEffect, useState } from 'react'
import type { AgentModelsResult } from '../../features/setup/models'
import { agentFor } from '../../shared/agents'
import { call } from './state'

export type Choice = { engine: string; model: string; effort: string; info?: AgentModelsResult }

export function useAgentModels(id: string, seed?: AgentModelsResult) {
  const [result, setResult] = useState<AgentModelsResult>()
  useEffect(() => {
    if (!id || seed?.agentId === id) return
    let active = true
    setResult(undefined)
    void call('agent.models', { id })
      .catch(() => ({ agentId: id, defaultModel: null, models: [], source: null }))
      .then((info) => {
        if (active) setResult(info)
      })
    return () => {
      active = false
    }
  }, [id, seed])
  return seed?.agentId === id ? seed : result?.agentId === id ? result : undefined
}

export function modelSettings(info: AgentModelsResult | undefined, model: string) {
  const id = model || info?.defaultModel || info?.models.find((m) => m.isDefault)?.id
  const option = info?.models.find((m) => m.id === id)
  const levels = option?.levels ?? []
  const fallback =
    levels.find((l) => l.id === info?.defaultLevel) ?? levels.find((l) => l.id === option?.defaultLevel)
  return { id, name: option?.name || id, levels, fallback }
}

export function useChatChoice(defaultEngine: string) {
  const [choice, setChoice] = useState<Choice>({ engine: defaultEngine, model: '', effort: '' })
  const { engine, model, effort } = choice
  const local = agentFor(engine)
  const info = useAgentModels(local?.id || '', choice.info)
  const current = modelSettings(info, model)
  const level = current.levels.find((l) => l.id === effort) ?? current.fallback
  // Preserve a restored explicit effort while discovery is pending or unavailable.
  const effective = level?.id || (!info?.models.length ? effort : '')
  const settings = {
    ...(local && model ? { model } : {}),
    ...(local && effective ? { effort: effective } : {})
  }
  return { choice: { ...choice, info }, setChoice, settings, current, level }
}
