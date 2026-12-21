#!/bin/sh
# Runs only in the hosted disposable VM, as a constant shell program in fresh
# mount, PID, IPC and network namespaces. Drop privileges before loading the lab.
set -eu
umask 022
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
phase() { printf '{"kind":"check","step":"%s"}\n' "$1"; }
phase namespace
ip link set lo up
phase loopback
mount -t tmpfs -o mode=755,size=16M,nodev,nosuid tmpfs /tmp
cd /tmp
mkdir -p usr dev dev/shm tmp run proc app/bin app/qualification app/node_modules app/browser app/assets etc
for d in bin lib lib64 sbin; do
    if [ -e "/usr/$d" ]; then ln -s "usr/$d" "$d"; fi
done
bind_ro() {
    mount --bind "$1" "$2"
    mount -o remount,bind,ro,nosuid,nodev "$2"
}
bind_ro /usr usr
phase system
for d in fonts alternatives; do
    mkdir "etc/$d"
    bind_ro "/etc/$d" "etc/$d"
done
printf 'guest:x:%s:%s::/tmp:/usr/sbin/nologin\n' "$1" "$2" >etc/passwd
printf 'guest:x:%s:\n' "$2" >etc/group
printf '127.0.0.1 localhost\n' >etc/hosts
printf 'passwd: files\ngroup: files\nhosts: files\n' >etc/nsswitch.conf
for f in ld.so.cache localtime os-release; do
    if [ -f "/etc/$f" ]; then
        touch "etc/$f"
        bind_ro "/etc/$f" "etc/$f"
    fi
done
for dev in null zero random urandom; do
    touch "dev/$dev"
    mount --bind "/dev/$dev" "dev/$dev"
done
ln -s /proc/self/fd dev/fd
mount --bind /proc proc
phase devices
for d in dev/shm tmp run; do
    mount -t tmpfs -o size=2G,nosuid,nodev,mode=1777 tmpfs "$d"
done
touch app/bin/node
phase mounts
bind_ro "$3" app/bin/node
bind_ro "$4" app/qualification
# Node resolves Playwright's sibling dependencies under a node_modules ancestor.
bind_ro "$5" app/node_modules
bind_ro "$6" app/browser
bind_ro "$7" app/assets
phase dependencies
exec /usr/sbin/chroot /tmp /usr/bin/setpriv --reuid="$1" --regid="$2" --clear-groups --no-new-privs \
  --inh-caps=-all --ambient-caps=-all --bounding-set=-all \
  /usr/bin/env -i PATH=/app/bin:/usr/bin:/bin SHERLOQ_ASSETS=/app/assets \
  PLAYWRIGHT_BROWSERS_PATH=/app/browser SHERLOQ_PLAYWRIGHT=/app/node_modules/playwright/index.mjs \
  /usr/bin/python3 -IB /app/qualification/ci/photo_measure.py "$8"
