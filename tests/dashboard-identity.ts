import assert from 'node:assert/strict'

export function checkDashboardIdentity(row: HTMLElement, locale: 'en' | 'zh-CN') {
  const identity = row.querySelector('.dashProfileIdentity')
  assert(identity)
  assert.equal(identity.querySelectorAll('.mark').length, 1)
  assert.equal(identity.querySelector('.identity bdi')?.textContent, 'Harbor')
  const fields = Array.from(identity.querySelectorAll('small'), (field) => field.textContent)
  assert.deepEqual(
    fields,
    locale === 'en'
      ? ['Nickname · Sample studio', 'Douyin ID · sample_studio']
      : ['昵称 · Sample studio', '抖音号 · sample_studio']
  )
}
