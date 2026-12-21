#!/bin/sh
# x86_64 Flatpaks are built under Rosetta (scripts/linux.mjs), where bubblewrap can't mount
# anything, so `flatpak build-export` fails to check the icons. FLATPAK_BWRAP points here for that
# build only: drop bubblewrap's options and run the command after "--" as it is. The icon check
# itself (size, format) still runs.
while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done
[ "$1" = "--" ] && shift
exec "$@"
