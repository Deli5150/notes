// Builds the Linux Flatpak (dist/Notes-<v>-x86_64.flatpak) on a Mac. Only x86_64 is released;
// --arm64 builds dist/Notes-<v>-aarch64.flatpak, which is the one that can be run and tested here.
// flatpak-builder only runs on Linux, so this uses a Colima VM of its own ("notes", 15 GB at
// most, so it can't fill the Mac's disk) and builds in a Debian container there: aarch64
// natively, x86_64 through Rosetta (where bubblewrap can't run, see flatpak/bwrap-nosandbox.sh). Runtimes and Electron downloads are kept in docker volumes.
//   brew install colima docker   (once)
//   npm run dist:linux [-- --arm64]
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit' })
const ok = (cmd, args) => {
  try {
    execFileSync(cmd, args, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

if (!ok('colima', ['status', '-p', 'notes']))
  run('colima', ['start', '-p', 'notes', '--vm-type', 'vz', '--vz-rosetta', '--cpu', '4', '--memory', '4', '--disk', '15'])

run('node', ['scripts/desktop.mjs']) // web build, version, google.json

const picked = process.argv.slice(2).filter((a) => a === '--x64' || a === '--arm64')
const arches = picked.length ? picked : ['--x64']
for (const arch of arches) {
  const platform = arch === '--x64' ? 'linux/amd64' : 'linux/arm64'
  const v = arch.slice(2)
  run('docker', [
    '--context', 'colima-notes', 'run', '--rm', '--privileged', '--platform', platform,
    '-v', `${root}:/src`, '-v', `notes-flatpak-${v}:/root/.local/share/flatpak`, '-v', `notes-cache-${v}:/root/.cache`,
    ...(v === 'x64' ? ['-e', 'FLATPAK_BWRAP=/src/scripts/flatpak/bwrap-nosandbox.sh'] : []),
    '-w', '/src/desktop', 'node:22-trixie', 'bash', '-c',
    [
      'set -e',
      'apt-get update -qq && apt-get install -y -qq flatpak flatpak-builder elfutils appstream-compose >/dev/null 2>&1',
      'flatpak remote-add --user --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo',
      `npx electron-builder --linux flatpak ${arch}`
    ].join('\n')
  ])
}
