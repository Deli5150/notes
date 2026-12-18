import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareVersions, newerRelease, pickRelease, versionLabel, type GitHubRelease } from '../src/lib/release.ts'

test('betas come before their release and after the one before', () => {
  const order = ['1.0.8', '1.0.9', '1.0.10-beta.1', '1.0.10-beta.2', '1.0.10-beta.10', '1.0.10', '1.1.0-beta.1', '1.1.0']
  for (let i = 1; i < order.length; i++) assert.ok(compareVersions(order[i - 1], order[i]) < 0, `${order[i - 1]} < ${order[i]}`)
  assert.equal(compareVersions('v1.0.10', '1.0.10'), 0)
})

const rel = (tag: string, prerelease = false): GitHubRelease => ({ tag_name: `v${tag}`, html_url: '', prerelease, assets: [{ name: `Notes-${tag}.apk`, browser_download_url: 'u', size: 1 }] })

test('only the beta channel is offered betas', () => {
  const all = [rel('1.0.10-beta.1', true), rel('1.0.9')]
  assert.equal(pickRelease(all, false)?.tag_name, 'v1.0.9')
  assert.equal(pickRelease(all, true)?.tag_name, 'v1.0.10-beta.1')
  assert.equal(newerRelease(rel('1.0.10-beta.1', true), '1.0.9', /\.apk$/), null)
  const found = newerRelease(rel('1.0.10-beta.1', true), '1.0.9', /^Notes-\d+\.\d+\.\d+(?:-[\w.]+)?\.apk$/, true)
  assert.equal(found?.beta, true)
  assert.equal(found?.asset?.name, 'Notes-1.0.10-beta.1.apk')
  // On a beta, the full release of that version is newer.
  assert.ok(newerRelease(rel('1.0.10'), '1.0.10-beta.2', null))
})

test('beta versions read nicely', () => {
  assert.equal(versionLabel('1.0.10-beta.2'), '1.0.10 Beta 2')
  assert.equal(versionLabel('1.0.9'), '1.0.9')
})
