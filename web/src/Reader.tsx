import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Highlighter,
  Maximize2,
  Minus,
  Plus,
  X,
} from 'lucide-react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Hit, Source } from './types'

// A lossless extraction of the scan inside the PDF. The first answer can paint
// before the full document and the PDF decoder have arrived.
const scan = new Image()
scan.src = './images/apollo-13-44.png'

function Page({
  pdf,
  number,
  hit,
  zoom,
}: {
  pdf?: PDFDocumentProxy
  number: number
  hit: Hit
  zoom: number
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState('Loading page…')
  const [width, setWidth] = useState(0)
  const [x, y, right, bottom] = hit.box
  const marked = number === hit.page
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(scroller.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!width) return
    const element = canvas.current!,
      area = scroller.current!
    let cancelled = false
    let render: RenderTask | undefined
    const paint = async () => {
      const px = Math.min(width - (width < 490 ? 22 : 50), 830) * zoom
      const dpi = Math.min(2.5, Math.max(1.5, devicePixelRatio))
      let height: number
      if (pdf) {
        const page = await pdf.getPage(number)
        if (cancelled) return
        const view = page.getViewport({ scale: px / page.getViewport({ scale: 1 }).width })
        height = view.height
        element.width = Math.floor(view.width * dpi)
        element.height = Math.floor(view.height * dpi)
        render = page.render({ canvas: element, viewport: view, transform: [dpi, 0, 0, dpi, 0, 0] })
        await render.promise
      } else {
        await scan.decode()
        if (cancelled) return
        height = (px * scan.naturalHeight) / scan.naturalWidth
        element.width = Math.round(px * dpi)
        element.height = Math.round(height * dpi)
        const context = element.getContext('2d')!
        context.imageSmoothingQuality = 'high'
        context.drawImage(scan, 0, 0, element.width, element.height)
      }
      element.style.width = px + 'px'
      element.style.height = height + 'px'
      if (cancelled) return
      area.scrollTop = marked
        ? Math.max(0, (height * (y + bottom)) / 2 - area.clientHeight * 0.46)
        : 0
      area.scrollLeft = Math.max(0, (area.scrollWidth - area.clientWidth) / 2)
      setStatus('')
    }
    void paint().catch(() => {
      if (!cancelled) setStatus('Page unavailable. Use the original PDF link above.')
    })
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [width, pdf, number, marked, y, bottom, zoom])
  return (
    <div
      className="paperArea"
      ref={scroller}
      tabIndex={0}
      aria-label="Scrollable PDF page"
      role="region"
    >
      {status && (
        <div role="status" className="load">
          {status}
        </div>
      )}
      <div className="paper" style={{ visibility: status ? 'hidden' : 'visible' }}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={'Page ' + number + (marked ? '. Highlighted passage: ' + hit.text : '')}
        />
        {marked && !status && (
          <span
            className={
              hit.doc === 'apollo-13-report' && number === 44 ? 'highlight opening' : 'highlight'
            }
            style={{
              left: x * 100 + '%',
              top: y * 100 + '%',
              width: (right - x) * 100 + '%',
              height: (bottom - y) * 100 + '%',
            }}
          />
        )}
      </div>
    </div>
  )
}

function PageNumber({
  value,
  max,
  change,
}: {
  value: number
  max: number
  change: (v: number) => void
}) {
  const [input, set] = useState(String(value))
  return (
    <input
      aria-label="Page number"
      className="number"
      inputMode="numeric"
      value={input}
      onFocus={(e) => e.target.select()}
      onChange={(e) => set(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
      onBlur={() => {
        const n = Number(input)
        if (n >= 1 && n <= max) change(n)
        else set(String(value))
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

export default function Reader({ hit, source }: { hit: Hit; source: Source }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [error, setError] = useState(false)
  const [num, go] = useState(hit.page)
  const [zoom, scale] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const host = useRef<HTMLElement>(null)
  const expand = useRef<HTMLButtonElement>(null)
  const url = source.url.replace('?attachment=true', '') + '#page=' + num
  const fastPage = source.id === 'apollo-13-report' && num === 44
  useEffect(() => {
    let active = true
    let release: (() => void) | undefined
    const load = async () => {
      const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
      if (!active) return
      GlobalWorkerOptions.workerSrc = worker
      const job = getDocument({
        url: './archive/documents/' + source.id + '.pdf',
        wasmUrl: new URL('./pdf/wasm/', location.href).href,
        standardFontDataUrl: new URL('./pdf/standard_fonts/', location.href).href,
        cMapUrl: new URL('./pdf/cmaps/', location.href).href,
      })
      release = () => {
        void job.destroy()
      }
      const doc = await job.promise
      if (active) setPdf(doc)
    }
    void load().catch(() => {
      if (active) setError(true)
    })
    return () => {
      active = false
      release?.()
    }
  }, [source.id])
  useEffect(() => {
    if (!expanded) return
    const shell = document.querySelector<HTMLElement>('.shell')!
    const oldOverflow = document.body.style.overflow
    const adjacent = Array.from(
      shell.querySelectorAll<HTMLElement>('header,.searchBand,.results,.fallback'),
    )
    adjacent.forEach((el) => (el.inert = true))
    document.body.style.overflow = 'hidden'
    expand.current?.focus()
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    document.addEventListener('keydown', escape)
    return () => {
      adjacent.forEach((el) => (el.inert = false))
      document.body.style.overflow = oldOverflow
      document.removeEventListener('keydown', escape)
      expand.current?.focus({ preventScroll: true })
    }
  }, [expanded])
  return (
    <section
      className={'reader' + (expanded ? ' expanded' : '')}
      ref={host}
      aria-label="Document reader"
    >
      <div className="docTitle">
        <FileText size={18} />
        <h2>{source.title}</h2>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open original NASA PDF"
          title="Open original NASA PDF"
        >
          <span>Original</span>
          <ExternalLink size={15} />
        </a>
        <button
          ref={expand}
          className="icon"
          title={expanded ? 'Close expanded reader' : 'Expand reader'}
          aria-label={expanded ? 'Close expanded reader' : 'Expand reader'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <X /> : <Maximize2 />}
        </button>
      </div>
      <div className="tools">
        <button
          className="icon"
          onClick={() => go(num - 1)}
          disabled={num <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft />
        </button>
        <PageNumber key={num} value={num} max={source.pages} change={go} />
        <span className="total">of {source.pages}</span>
        <button
          className="icon"
          onClick={() => go(num + 1)}
          disabled={num >= source.pages}
          aria-label="Next page"
        >
          <ChevronRight />
        </button>
        <button
          className="return"
          disabled={num === hit.page}
          onClick={() => go(hit.page)}
          title="Return to highlighted page"
          aria-label={num === hit.page ? 'Match on this page' : 'Back to match'}
        >
          <Highlighter size={15} />
          <span>{num === hit.page ? 'Match' : 'Back to match'}</span>
        </button>
        <div className="zoom">
          <button
            className="icon"
            disabled={zoom <= 0.5}
            aria-label="Zoom out"
            onClick={() => scale(zoom - 0.25)}
          >
            <Minus />
          </button>
          <button
            className="pct"
            aria-label={`Reset zoom, ${Math.round(zoom * 100)}%`}
            onClick={() => scale(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            className="icon"
            disabled={zoom >= 2}
            aria-label="Zoom in"
            onClick={() => scale(zoom + 0.25)}
          >
            <Plus />
          </button>
        </div>
      </div>
      {error && !fastPage ? (
        <p className="load">
          Couldn’t load this scan.{' '}
          <a href={url} target="_blank" rel="noreferrer">
            Open it at NASA
          </a>
        </p>
      ) : pdf || fastPage ? (
        <Page key={num} pdf={pdf} number={num} hit={hit} zoom={zoom} />
      ) : (
        <p className="load" role="status">
          Opening report…
        </p>
      )}
    </section>
  )
}
