// Where Notes's updates come from: the GitHub repo's Releases (published by scripts/release.mjs).
// desktop/updater.cjs has the same file-name patterns for the desktop installs.

export const RELEASE_REPO = 'Deli5150/notes'
export const REPO_URL = `https://github.com/${RELEASE_REPO}`
export const RELEASES_PAGE = `${REPO_URL}/releases/latest`
export const LATEST_RELEASE_API = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`

export interface GitHubRelease {
  tag_name: string
  body?: string
  html_url: string
  draft?: boolean
  prerelease?: boolean
  assets: Array<{ name: string; browser_download_url: string; size: number; digest?: string | null }>
}

export interface ReleaseInfo {
  version: string
  beta?: boolean
  notes: string
  page: string
  asset?: { name: string; url: string; size: number; sha256?: string }
}

export type UpdateState = 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'

export interface UpdateStatus {
  current: string
  state: UpdateState
  /** Whether this install can download and install updates itself. */
  inApp: boolean
  version?: string
  /** The new version is a beta (pre-release). */
  beta?: boolean
  notes?: string
  page?: string
  progress?: number
  error?: string
  lastCheck?: number
  /** The new version's file for this platform (the .ipa on an iPhone, for the sideloading apps). */
  assetUrl?: string
}

/**
 * Versions are 1.2.3 or, for betas, 1.2.3-beta.4. A beta comes before its release
 * (1.0.10-beta.2 < 1.0.10) and after the release before it (1.0.9 < 1.0.10-beta.1).
 */
function parse(v: string): { nums: number[]; pre: Array<number | string> | null } {
  const [main, ...rest] = v.trim().replace(/^v/i, '').split('-')
  const pre = rest.length ? rest.join('-').split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : null
  return { nums: main.split('.').map((n) => Number.parseInt(n, 10) || 0), pre }
}

export function compareVersions(a: string, b: string): number {
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0)
    if (d) return d
  }
  if (!x.pre || !y.pre) return x.pre ? -1 : y.pre ? 1 : 0
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    if (p === q) continue
    if (typeof p === 'number' && typeof q === 'number') return p - q
    return String(p) < String(q) ? -1 : 1
  }
  return 0
}

export const isBeta = (v: string): boolean => /-/.test(v)

/** "1.0.10 Beta 2" for "1.0.10-beta.2". */
export const versionLabel = (v: string): string => v.replace(/-beta\.?(\d+)?$/i, (_m, n) => ` Beta${n ? ` ${n}` : ''}`)

/** All releases, newest first (betas included): the newest one this channel takes. */
export const RELEASES_API = `https://api.github.com/repos/${RELEASE_REPO}/releases?per_page=20`

/** The newest release to offer: stable only, or betas too. */
export function pickRelease(releases: GitHubRelease[], beta: boolean): GitHubRelease | null {
  let best: GitHubRelease | null = null
  for (const r of releases) {
    if (r.draft || (r.prerelease && !beta)) continue
    if (!best || compareVersions(r.tag_name, best.tag_name) > 0) best = r
  }
  return best
}

/** The release, if newer than `current`, with the asset matching `pattern` (if any). */
export function newerRelease(release: GitHubRelease, current: string, pattern: RegExp | null, beta = false): ReleaseInfo | null {
  if (release.draft || (release.prerelease && !beta)) return null
  const version = release.tag_name.replace(/^v/i, '')
  if (compareVersions(version, current) <= 0) return null
  const file = pattern ? release.assets.find((a) => pattern.test(a.name)) : undefined
  return {
    version,
    beta: Boolean(release.prerelease) || isBeta(version),
    notes: (release.body ?? '').trim(),
    page: release.html_url,
    asset: file && {
      name: file.name,
      url: file.browser_download_url,
      size: file.size,
      sha256: file.digest?.startsWith('sha256:') ? file.digest.slice(7) : undefined
    }
  }
}
