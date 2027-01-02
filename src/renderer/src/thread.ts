import { create } from 'zustand'
import { go } from './state'
type Thread = { brand: string; account: string; watch: string; key: string }
export const useThread = create<{ target?: Thread }>(() => ({}))
export function openThread(brand: string, account: string, watch: string, key: string) {
  useThread.setState({ target: { brand, account, watch, key } })
  go('inbox')
}
