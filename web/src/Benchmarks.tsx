import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { benchmark } from './client'
import { methods, names, type Report, type Source } from './types'

const metrics = [
  ['recall', 'Recall@5', 'Share of labeled pages found in the first five results.'],
  ['mrr', 'MRR@10', 'Reciprocal of the first labeled rank, or zero for a miss.'],
  ['ndcg', 'nDCG@10', 'Credit for every labeled page in the top ten, weighted toward the top.'],
] as const

export default function Benchmarks({
  run,
  source,
}: {
  run: (q: string) => void
  source: (id: string) => Source
}) {
  const [data, set] = useState<Report>()
  const [error, fail] = useState(false)
  const [misses, filter] = useState(false)
  useEffect(() => {
    benchmark()
      .then(set)
      .catch(() => fail(true))
  }, [])
  if (error)
    return (
      <div className="empty">
        Couldn’t load the measurements. <button onClick={() => location.reload()}>Reload</button>
      </div>
    )
  if (!data)
    return (
      <div className="load" role="status">
        Loading measurements…
      </div>
    )
  const { results, cases, index } = data
  return (
    <main className="wrap benchmarks">
      <div className="intro">
        <h1>Retrieval benchmarks</h1>
        <p>
          {cases.length} questions across six missions. Each has one or more reference pages
          selected from the scans. Other pages may also answer the question.
        </p>
      </div>
      <div className="metrics">
        {metrics.map(([id, title, info]) => (
          <section key={id}>
            <h2>{title}</h2>
            {methods.map((method) => (
              <div className="barRow" key={method}>
                <span>{names[method]}</span>
                <span className="track">
                  <span className={method} style={{ width: results[method][id] * 100 + '%' }} />
                </span>
                <b>
                  {id === 'recall'
                    ? (results[method][id] * 100).toFixed(1) + '%'
                    : results[method][id].toFixed(3)}
                </b>
              </div>
            ))}
            <p>{info}</p>
          </section>
        ))}
      </div>
      <div className="performance">
        <section>
          <h2>Search latency</h2>
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Median</th>
                <th>95th percentile</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => (
                <tr key={m}>
                  <td>{names[m]}</td>
                  <td>{results[m].p50.toFixed(2)} ms</td>
                  <td>{results[m].p95.toFixed(2)} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {data.repeats * cases.length} warm searches per method. Includes query encoding where
            applicable and ranking. Excludes network and rendering time.
          </p>
        </section>
        <section>
          <h2>Building the index</h2>
          <table>
            <thead>
              <tr>
                <th>Stage</th>
                <th>Elapsed</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>PDF extraction</td>
                <td>{index.extract.toFixed(2)} s</td>
              </tr>
              <tr>
                <td>Passage embeddings</td>
                <td>{index.embed.toFixed(2)} s</td>
              </tr>
              <tr>
                <td>FAISS insertion</td>
                <td>{(index.faiss * 1000).toFixed(2)} ms</td>
              </tr>
            </tbody>
          </table>
          <p>
            {data.count.toLocaleString('en-US')} passages, 384 dimensions. One CPU build
            {data.build_quota ? ' with a ' + data.build_quota + '-core quota' : ''}, excluding
            downloads and model loading.
          </p>
        </section>
      </div>
      <details>
        <summary>Measurement details</summary>
        <p>
          Python service on {data.cpu}, {data.threads} PyTorch threads.{' '}
          {data.build_quota && 'The CPU quota applied only to the index build.'} Quality scores
          average the individual questions. The benchmark searches all documents, with no mission or
          date filters.
        </p>
        <p>
          Semantic search uses BGE-small-en-v1.5 and exact cosine ranking. Keyword search uses BM25.
          Hybrid search combines page ranks using reciprocal rank fusion with k = 60. The public
          demo uses a quantized query encoder for new questions, so rankings can differ.
        </p>
      </details>
      <div className="casesHead">
        <h2>Reference page ranks</h2>
        <label>
          <input type="checkbox" checked={misses} onChange={(e) => filter(e.target.checked)} />
          Show misses only
        </label>
      </div>
      <p>
        Select a question to compare its results. A dash means no reference page appeared in the
        first ten.
      </p>
      <div className="caseRow legend">
        <span>Question and reference</span>
        {methods.map((m) => (
          <span key={m}>{names[m]}</span>
        ))}
      </div>
      {cases
        .filter((c) => !misses || methods.some((m) => !c.ranks[m].length))
        .map((c) => (
          <button className="caseRow" key={c.query} onClick={() => run(c.query)}>
            <span>
              {c.query} <ArrowUpRight size={14} />
              <small>
                {source(c.doc).title} · {c.pages.length === 1 ? 'p.' : 'pp.'} {c.pages.join(', ')}
              </small>
            </span>
            {methods.map((m) => (
              <span key={m}>
                <i>{names[m]}</i>
                {c.ranks[m].join(', ') || '—'}
              </span>
            ))}
          </button>
        ))}
    </main>
  )
}
