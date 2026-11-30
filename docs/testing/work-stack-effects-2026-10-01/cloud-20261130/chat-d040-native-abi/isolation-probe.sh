#!/usr/bin/env bash
set -u
bwrap --unshare-all --unshare-user --die-with-parent --ro-bind /usr /usr \
  --ro-bind-try /lib /lib --ro-bind-try /lib64 /lib64 -- /usr/bin/true
