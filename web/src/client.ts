import type { Catalog, Filters, Rankings, Report } from './types'

export const live = import.meta.env.VITE_API === 'true'
const base = new URL('./', location.href).href
let worker: Worker | undefined
let sequence = 0

async function read<T>(path: string): Promise<T> {
  const response = await fetch(base + path)
  if (!response.ok) throw Error('Archive unavailable')
  return response.json()
}

export const catalog = () => read<Catalog>(live ? 'api/catalog' : 'archive/catalog.json')
export const benchmark = () => read<Report>(live ? 'api/benchmarks' : 'archive/benchmarks.json')
export type ResponseSet = { ranking: Rankings; fallback?: boolean }
export const params = (query: string, filters: Filters) => {
  const p = new URLSearchParams({ q: query })
  Object.entries(filters).forEach(([key, value]) => {
    if (value) p.set(key, String(value))
  })
  return p
}

export async function retrieve(
  collection: Catalog,
  query: string,
  filters: Filters,
  progress: (message: string) => void,
): Promise<ResponseSet> {
  if (live) {
    const result = await read<{ rankings: Rankings }>('api/search?' + params(query, filters))
    return { ranking: result.rankings }
  }
  if (
    collection.opening &&
    query === collection.examples[0] &&
    !Object.values(filters).some(Boolean)
  ) {
    return { ranking: collection.opening }
  }
  const id = ++sequence
  const client = (worker ??= new Worker(new URL('./search.worker.ts', import.meta.url), {
    type: 'module',
  }))
  return new Promise((resolve, reject) => {
    const clear = () => {
      client.removeEventListener('message', receive)
      client.removeEventListener('error', fail)
    }
    const fail = () => {
      clear()
      worker = undefined
      reject(Error('Search offline'))
    }
    const receive = (event: MessageEvent) => {
      if (event.data.id !== id) return
      if (event.data.progress) return progress(event.data.progress)
      clear()
      if (event.data.error) reject(Error('Search failed'))
      else resolve(event.data)
    }
    client.addEventListener('message', receive)
    client.addEventListener('error', fail)
    client.postMessage({ base, query, filters, prompt: collection.prompt, id })
  })
}
