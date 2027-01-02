import assert from 'node:assert/strict'

// Run only in the disposable Electron workspace, where Chromium computes the actual layout.
export async function checkAccountPicker(wc) {
  const result = await wc.executeJavaScript(`(async () => {
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const accounts = [...document.querySelectorAll('.sidebar nav button')]
      .find(button => ['Accounts', '账号管理'].includes(button.textContent.trim()))
    accounts.click()
    await nextFrame()
    document.querySelector('.view .heading button.primary').click()
    await nextFrame()

    const measure = () => {
      const body = document.querySelector('dialog[open] .drawerContent')
      const list = body.querySelector('.platformPicker')
      const remaining = body.getBoundingClientRect().bottom - parseFloat(getComputedStyle(body).paddingBottom)
      const last = body.querySelector('.platformStep > button') || list
      return {
        gap: remaining - last.getBoundingClientRect().bottom,
        scrolls: list.scrollHeight > list.clientHeight && body.scrollHeight === body.clientHeight,
        height: list.clientHeight
      }
    }
    const first = measure()
    const choose = async () => {
      document.querySelector('.platformPicker button').click()
      await nextFrame()
    }
    await choose()
    const values = () => [...document.querySelectorAll('#accountForm input')].map(input => input.value)
    for (const [i, input] of [...document.querySelectorAll('#accountForm input')].entries()) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'sample' + i)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await nextFrame()
    document.querySelector('.selectedPlatform button[aria-label]').click()
    await nextFrame()
    const returning = measure()
    await choose()
    return { first, returning, fields: values() }
  })()`)
  for (const step of [result.first, result.returning]) {
    assert(Math.abs(step.gap) <= 1, 'The platform step should fill the drawer body')
    assert(step.scrolls, 'Only the platform list should scroll')
  }
  assert(result.returning.height < result.first.height, 'Allow room for the keep-platform action')
  assert.deepEqual(result.fields, ['sample0', 'sample1'])
}
