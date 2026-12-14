export const methods = ['semantic', 'keyword', 'hybrid'] as const
export type Mode = (typeof methods)[number]
export const names = { semantic: 'Semantic', keyword: 'Keyword', hybrid: 'Hybrid' }
export type Filters = { mission?: number; year?: number; kind?: string }
export type Source = {
  id: string
  title: string
  mission: number
  kind: string
  year: number
  pages: number
  url: string
}
export type Passage = {
  doc: string
  page: number
  text: string
  box: [number, number, number, number]
}
export type Hit = Passage & { id: number; score: number }
export type Rankings = Record<Mode, Hit[]>
export type Catalog = {
  documents: Source[]
  examples: string[]
  count: number
  opening?: Rankings
  prompt: string
}
export type SearchJob = {
  base: string
  query: string
  filters: Filters
  prompt: string
  id: number
}
export type Report = {
  results: Record<Mode, { recall: number; mrr: number; ndcg: number; p50: number; p95: number }>
  cases: { query: string; doc: string; pages: number[]; ranks: Record<Mode, number[]> }[]
  index: { extract: number; embed: number; faiss: number }
  count: number
  cpu: string
  build_quota?: string
  threads: number
  repeats: number
}
