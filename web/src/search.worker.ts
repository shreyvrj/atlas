import type { Hit, Passage, SearchJob, Source } from './types'

const stop = new Set(
  'a an and are as at be by did do does for from had has have how in is it of on or that the their them they this to was were what when where which who why with'.split(
    ' ',
  ),
)
function tokens(text: string) {
  const merged = text.toLowerCase().replace(/\bapollo[ -]?(\d+)\b/g, 'apollo$1')
  return (merged.match(/[a-z0-9]+/g) || []).filter((w) => !stop.has(w))
}

async function file(path: string) {
  const response = await fetch(path)
  if (!response.ok) throw new Error('Missing archive file')
  return response
}

async function load(base: string) {
  const [corpus, examples, buffer] = await Promise.all([
    file(base + 'archive/corpus.json').then((r) => r.json()),
    file(base + 'archive/questions.json').then((r) => r.json()),
    file(base + 'archive/vectors.f32').then((r) => r.arrayBuffer()),
  ])
  const rows: Passage[] = corpus.passages
  const vectors = new Float32Array(buffer)
  if (vectors.length !== rows.length * 384) throw new Error('Mismatched index')
  const docs = new Map<string, Source>(corpus.documents.map((d: Source) => [d.id, d]))
  const terms = rows.map((r) => tokens(docs.get(r.doc)!.title + ' ' + r.text))
  const mean = terms.reduce((total, t) => total + t.length, 0) / rows.length
  const postings = new Map<string, number[]>()
  terms.forEach((words, i) => {
    const counts = new Map<string, number>()
    for (const w of words) counts.set(w, (counts.get(w) || 0) + 1)
    const norm = 1.2 * (0.25 + (0.75 * words.length) / mean)
    for (const [word, tf] of counts) {
      const list = postings.get(word) || []
      list.push(i, (tf * 2.2) / (tf + norm))
      postings.set(word, list)
    }
  })
  const saved = new Map<string, Float32Array>(
    Object.entries(examples as Record<string, number[]>).map(([text, embedding]) => [
      text,
      Float32Array.from(embedding),
    ]),
  )
  return { docs, rows, vectors, postings, saved }
}

function key(hit: Passage) {
  return hit.doc + '/' + hit.page
}

function fuse(dense: Hit[], sparse: Hit[]) {
  const scores = new Map<string, { rank: number; hit: Hit }>()
  for (const list of [dense, sparse])
    list.forEach((hit, i) => {
      const page = key(hit),
        prior = scores.get(page)
      const score = (prior?.hit.score || 0) + 1 / (61 + i)
      const best = prior && prior.rank <= i ? prior : { rank: i, hit }
      scores.set(page, { rank: best.rank, hit: { ...best.hit, score } })
    })
  return Array.from(scores.values(), (v) => v.hit).sort((a, b) => b.score - a.score)
}

let archive: ReturnType<typeof load> | undefined
let encoder: Promise<(text: string) => Promise<Float32Array>> | undefined
async function search(job: SearchJob) {
  const { query, id, filters, base, prompt } = job
  const { docs, rows, vectors, postings, saved } = await (archive ??= load(base))
  const allowed = new Set(
    [...docs]
      .filter(
        ([, d]) =>
          (!filters.mission || filters.mission === d.mission) &&
          (!filters.year || filters.year === d.year) &&
          (!filters.kind || filters.kind === d.kind),
      )
      .map(([k]) => k),
  )
  function ranked(scores: Float64Array, positive = false) {
    const seen = new Set<string>(),
      hits: Hit[] = []
    const order = Array.from(rows.keys()).filter(
      (i) => allowed.has(rows[i].doc) && (!positive || scores[i] > 0),
    )
    order.sort((a, b) => scores[b] - scores[a])
    for (const i of order) {
      const page = key(rows[i])
      if (seen.has(page)) continue
      seen.add(page)
      hits.push({ ...rows[i], id: i, score: scores[i] })
      if (hits.length === 100) break
    }
    return hits
  }
  const weights = new Float64Array(rows.length)
  for (const term of new Set(tokens(query))) {
    const list = postings.get(term)
    if (!list) continue
    const idf = Math.log((rows.length + 1) / (list.length / 2 + 0.5))
    for (let j = 0; j < list.length; j += 2) weights[list[j]] += list[j + 1] * idf
  }
  const keyword = ranked(weights, true)
  let vector = saved.get(query)
  if (!vector) {
    postMessage({
      id,
      progress: encoder ? 'Searching passages…' : 'Loading the search model (34 MB)…',
    })
    try {
      encoder ??= import('./encoder').then((module) => module.loadEncoder(base))
      vector = await (await encoder)(prompt + query)
      saved.set(query, vector)
    } catch {
      encoder = undefined
      postMessage({
        id,
        ranking: { semantic: [], keyword: keyword.slice(0, 10), hybrid: [] },
        fallback: true,
      })
      return
    }
  }
  const scores = new Float64Array(rows.length)
  for (let i = 0; i < rows.length; i++) {
    let product = 0
    for (let j = 0; j < 384; j++) product += vectors[i * 384 + j] * vector[j]
    scores[i] = product
  }
  const semantic = ranked(scores)
  const hybrid = fuse(semantic, keyword)
  postMessage({
    id,
    ranking: {
      semantic: semantic.slice(0, 10),
      keyword: keyword.slice(0, 10),
      hybrid: hybrid.slice(0, 10),
    },
  })
}

self.onmessage = (event: MessageEvent<SearchJob>) => {
  void search(event.data).catch(() => {
    archive = undefined
    postMessage({ id: event.data.id, error: true })
  })
}
