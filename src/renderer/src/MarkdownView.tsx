import type { ReactNode } from 'react'

function unescapeMd(text: string) {
  return text.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i

function resolveImage(rawSrc: string, images: Record<string, string>): string | undefined {
  if (!rawSrc) return undefined
  if (images[rawSrc]) return images[rawSrc]
  const clean = rawSrc.replace(/^\.\//, '')
  if (images[clean]) return images[clean]
  try {
    const decoded = decodeURIComponent(clean)
    if (images[decoded]) return images[decoded]
    const base = decoded.split(/[\\/]/).pop()
    if (base && images[base]) return images[base]
  } catch {
    const base = clean.split(/[\\/]/).pop()
    if (base && images[base]) return images[base]
  }
  if (SAFE_DATA_IMAGE_RE.test(rawSrc)) return rawSrc
  return undefined
}

function renderInline(
  text: string,
  images: Record<string, string>,
  keyPrefix: string,
  onImageClick?: (rawSrc: string) => void
): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern =
    /(!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]|\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*]+)\*)/g
  let last = 0
  let match: RegExpExecArray | null
  let idx = 0

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(unescapeMd(text.slice(last, match.index)))
    const key = `${keyPrefix}-${idx++}`
    if (match[3] !== undefined) {
      const alt = unescapeMd(match[2] || '')
      const rawSrc = match[3].replace(/^<|>$/g, '')
      const src = resolveImage(rawSrc, images)
      nodes.push(
        src ? (
          <img
            key={key}
            className={'mdImage' + (onImageClick ? ' clickable' : '')}
            src={src}
            alt={alt}
            onClick={onImageClick ? () => onImageClick(rawSrc) : undefined}
          />
        ) : (
          <span key={key} className="mdMissingMedia">
            [{alt || rawSrc}]
          </span>
        )
      )
    } else if (match[4] !== undefined) {
      const rawSrc = match[4].trim()
      const src = resolveImage(rawSrc, images)
      nodes.push(
        src ? (
          <img
            key={key}
            className={'mdImage' + (onImageClick ? ' clickable' : '')}
            src={src}
            alt={rawSrc}
            onClick={onImageClick ? () => onImageClick(rawSrc) : undefined}
          />
        ) : (
          <span key={key} className="mdMissingMedia">
            [{rawSrc}]
          </span>
        )
      )
    } else if (match[5] !== undefined && match[6] !== undefined) {
      nodes.push(
        <span key={key} className="mdLink" title={match[6]}>
          {unescapeMd(match[5])}
        </span>
      )
    } else if (match[7] !== undefined) {
      nodes.push(<code key={key}>{match[7]}</code>)
    } else if (match[8] !== undefined || match[9] !== undefined) {
      nodes.push(<strong key={key}>{unescapeMd(match[8] ?? match[9])}</strong>)
    } else if (match[10] !== undefined) {
      nodes.push(<del key={key}>{unescapeMd(match[10])}</del>)
    } else if (match[11] !== undefined) {
      nodes.push(<em key={key}>{unescapeMd(match[11])}</em>)
    }
    last = match.index + match[0].length
  }
  if (last < text.length) nodes.push(unescapeMd(text.slice(last)))
  return nodes
}

export function MarkdownView({
  body,
  frontmatter,
  images,
  onImageClick
}: {
  body: string
  frontmatter?: Record<string, string>
  images: Record<string, string>
  onImageClick?: (rawSrc: string) => void
}) {
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let key = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      i++
      blocks.push(
        <pre key={key++} className="mdCodeBlock" data-lang={lang || undefined}>
          <code>{codeLines.join('\n')}</code>
        </pre>
      )
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={key++} className="mdRule" />)
      i++
      continue
    }

    // Heading
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/)
    if (heading) {
      const level = heading[1].length
      const content = renderInline(heading[2], images, `h-${key}`, onImageClick)
      if (level === 1) blocks.push(<h1 key={key++}>{content}</h1>)
      else if (level === 2) blocks.push(<h2 key={key++}>{content}</h2>)
      else if (level === 3) blocks.push(<h3 key={key++}>{content}</h3>)
      else blocks.push(<h4 key={key++}>{content}</h4>)
      i++
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      blocks.push(
        <blockquote key={key++} className="mdQuote">
          {quoteLines.map((q, idx) => (
            <p key={idx}>{renderInline(q, images, `q-${key}-${idx}`, onImageClick)}</p>
          ))}
        </blockquote>
      )
      continue
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim())
      const header = parseRow(lines[i])
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseRow(lines[i]))
        i++
      }
      const tblKey = key++
      blocks.push(
        <div key={tblKey} className="tableCard mdTableWrap">
          <table>
            <thead>
              <tr>
                {header.map((cell, ci) => (
                  <th key={ci}>{renderInline(cell, images, `th-${tblKey}-${ci}`, onImageClick)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>
                      {renderInline(cell, images, `td-${tblKey}-${ri}-${ci}`, onImageClick)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    // Unordered or task list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: Array<{ text: string; checked?: boolean }> = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const rawItem = lines[i].trim().replace(/^[-*+]\s+/, '')
        const task = rawItem.match(/^\[(x|X| )\]\s+(.*)$/)
        if (task) items.push({ text: task[2], checked: task[1].toLowerCase() === 'x' })
        else items.push({ text: rawItem })
        i++
      }
      const listKey = key++
      blocks.push(
        <ul key={listKey} className="mdList">
          {items.map((item, idx) => (
            <li key={idx}>
              {item.checked !== undefined && (
                <input type="checkbox" readOnly checked={item.checked} className="mdTaskBox" />
              )}
              <span>{renderInline(item.text, images, `ul-${listKey}-${idx}`, onImageClick)}</span>
            </li>
          ))}
        </ul>
      )
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i++
      }
      const listKey = key++
      blocks.push(
        <ol key={listKey} className="mdList">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, images, `ol-${listKey}-${idx}`, onImageClick)}</li>
          ))}
        </ol>
      )
      continue
    }

    // Standalone image line
    const soloImg = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/)
    if (soloImg) {
      const alt = soloImg[1] || ''
      const rawSrc = soloImg[2].replace(/^<|>$/g, '')
      const src = resolveImage(rawSrc, images)
      blocks.push(
        <figure key={key++} className="mdFigure">
          {src ? (
            <img
              className={'mdImage' + (onImageClick ? ' clickable' : '')}
              src={src}
              alt={alt}
              onClick={onImageClick ? () => onImageClick(rawSrc) : undefined}
            />
          ) : (
            <span className="mdMissingMedia">[{alt || rawSrc}]</span>
          )}
          {alt && <figcaption>{alt}</figcaption>}
        </figure>
      )
      i++
      continue
    }

    // Paragraph (coalesce contiguous plain lines)
    const para: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s+|```|>|[-*+]\s+|\d+\.\s+|(-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim())
    ) {
      para.push(lines[i].trim())
      i++
    }
    const pKey = key++
    blocks.push(<p key={pKey}>{renderInline(para.join(' '), images, `p-${pKey}`, onImageClick)}</p>)
  }

  const metaEntries = Object.entries(frontmatter || {}).filter(([, v]) => v)

  return (
    <article className="mdArticle">
      {metaEntries.length > 0 && (
        <div className="mdFrontmatter">
          {metaEntries.map(([k, v]) => (
            <span key={k} className="pill muted">
              <b>{k}:</b> {v}
            </span>
          ))}
        </div>
      )}
      {blocks.length > 0 ? blocks : <p className="muted">Empty Markdown file.</p>}
    </article>
  )
}
