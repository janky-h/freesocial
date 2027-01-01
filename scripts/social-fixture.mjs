import { createServer } from 'node:http'
export async function fixtureSite(
  media,
  {
    profile = '/@ferry',
    post = '/@ferry/12345',
    trend = '/explore',
    editor = 'What is on your mind?',
    submit = 'Publish',
    video = false,
    chinese = false,
    title = false
  } = {}
) {
  let text = ''
  let submits = 0
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html;charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'"
    )
    const page = (body) =>
      res.end(
        `<!doctype html><html lang="en"><title>FreeSocial test publisher</title><style>body{font:18px system-ui;max-width:800px;margin:30px auto}td,th{padding:14px;text-align:left}textarea{width:500px;height:100px}button{font:inherit}</style><nav><a aria-label="My profile" href="${profile}">@ferry</a></nav><main>${body}</main></html>`
      )
    const table = (cols, rows) =>
      '<table><thead><tr>' +
      cols.map((col) => '<th>' + col + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>')
        .join('') +
      '</tbody></table>'
    if (media && req.url === '/picture.png') {
      res.setHeader('content-type', 'image/png')
      res.end(media)
      return
    }
    if (req.url === '/publish' && req.method === 'POST') {
      let data = Buffer.alloc(0)
      req.on('data', (b) => {
        data = Buffer.concat([data, b])
      })
      req.on('end', () => {
        const value = media
          ? data.includes(media) &&
            (!title || data.includes('Bay crossing')) &&
            data.includes('Crossing the bay at dawn')
            ? 'Crossing the bay at dawn'
            : null
          : new URLSearchParams(data.toString()).get('body')
        if (value !== 'Crossing the bay at dawn') {
          res.writeHead(400)
          res.end()
          return
        }
        text = value
        submits++
        res.writeHead(303, { Location: post })
        res.end()
      })
      return
    }
    if (req.url === trend)
      return page(
        (chinese ? '<h1>热门话题</h1>' : '<h1>Trending</h1>') +
          table(chinese ? ['话题', '热度'] : ['Topic', 'Volume'], [
            ['Morning ferry', '800'],
            ['Coastal walks', '150'],
            ['Night sailing', '98'],
            ['Fishing boats', '92'],
            ['Quiet beaches', '61']
          ])
      )
    if (req.url === post)
      return page(
        `<article><a href="${profile}">@ferry</a>${title ? '<h1>Bay crossing</h1>' : ''}<p>` +
          text +
          (video
            ? '<video controls></video>'
            : media
              ? '<img width="90" height="90" alt="Attachment" src="/picture.png">'
              : '') +
          (chinese
            ? '</p><p>阅读 120</p><p>0 赞</p><p>评论 5</p><p>分享 2</p></article>'
            : '</p><p>120 reads</p><p>0 likes</p><p>5 comments</p><p>2 shares</p></article>') +
          table(chinese ? ['作者', '评论', '时间'] : ['Author', 'Comment', 'Time'], [
            ['Ada', 'Lovely morning', '08:01'],
            ['Kai', 'See you there', '08:02'],
            ['Rain', 'Beautiful sea', '08:03'],
            ['Lee', 'Which pier?', '08:04'],
            ['Ray', 'Great view', '08:05']
          ])
      )
    page(
      '<form method="post" ' +
        (media ? 'enctype="multipart/form-data"' : '') +
        ' action="/publish">' +
        (media
          ? '<label>Upload media<input type="file" name="media" accept="' +
            (video ? 'video/mp4' : 'image/png') +
            '"></label>'
          : '') +
        (title ? '<label>Title<input type="text" name="title"></label>' : '') +
        '<label>' +
        editor +
        '<textarea name="body"></textarea></label><p>Public</p><button type="submit">' +
        submit +
        '</button></form>'
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    count: () => submits,
    close: () => {
      server.close()
      server.closeAllConnections()
    }
  }
}
