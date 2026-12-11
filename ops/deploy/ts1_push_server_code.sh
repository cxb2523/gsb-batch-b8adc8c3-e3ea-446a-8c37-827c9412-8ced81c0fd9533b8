#!/bin/bash
# Push server code to the live game on ts1.
#
# On ts1 the game's code (toontown/, otp/, etc/, otpy/, astron/config) lives INSIDE the image, not in a folder that is mounted
# into the container. Copying files into /opt/ot-live/src does nothing. (This is what broke the 2026-12-03 deploy: the new code
# pack went out, the server kept running the old code, and every player was locked out with error 125.)
#
#   ops/deploy/ts1_push_server_code.sh <checkout> <file> [<file> ...] [--restart] [--commit]
#   e.g. ops/deploy/ts1_push_server_code.sh ~/open-toontown-anywhere etc/toon.dc etc/otp.dc toontown/chat/ChatAgentUD.py --restart --commit
#
# It copies each file (path relative to <checkout>) into the running container's /ot/src, checks every copy byte for byte and prints
# the DC hash the server will load. --restart restarts the game and waits for the three districts. --commit then saves the container
# as the :vps image, so a container recreate keeps the change (a plain copy is lost then). A copy alone survives `docker restart`.
#
# After it: if etc/*.dc changed, run  python tools/probe_server_dc_hash.py https://toontown.puffsco.com
# BEFORE you publish the code pack, and again after. Publish the pack only when it says OK.
set -e
HOST=ts1
CONTAINER=ot-live
IMAGE=ghcr.io/lpuffyy/open-toontown-anywhere

ROOT="$1"; shift || true
FILES=(); RESTART=0; COMMIT=0
for a in "$@"; do
  case "$a" in
    --restart) RESTART=1 ;;
    --commit) COMMIT=1 ;;
    *) FILES+=("$a") ;;
  esac
done
if [ -z "$ROOT" ] || [ ${#FILES[@]} -eq 0 ]; then sed -n '2,20p' "$0"; exit 1; fi
for f in "${FILES[@]}"; do [ -f "$ROOT/$f" ] || { echo "missing: $ROOT/$f"; exit 1; }; done

echo "copying ${#FILES[@]} file(s) into $CONTAINER:/ot/src ..."
tar -C "$ROOT" -cf - "${FILES[@]}" | ssh $HOST "sudo docker cp - $CONTAINER:/ot/src/"

bad=0
for f in "${FILES[@]}"; do
  a=$(tr -d '\r' < "$ROOT/$f" | md5sum | cut -c1-32)
  b=$(ssh $HOST "sudo docker exec $CONTAINER cat /ot/src/$f" | tr -d '\r' | md5sum | cut -c1-32)
  [ "$a" = "$b" ] || { echo "MISMATCH after copy: $f"; bad=1; }
done
[ $bad = 0 ] || { echo "copy check failed, stopping"; exit 1; }
echo "all files arrived intact"

ssh $HOST "sudo docker exec $CONTAINER python -c \"
from panda3d.direct import DCFile
from panda3d.core import Filename
d = DCFile(); d.read(Filename('/ot/src/etc/otp.dc')); d.read(Filename('/ot/src/etc/toon.dc'))
print('DC hash the server will load: %#x' % d.getHash())\" 2>&1 | grep 'DC hash'"

if [ $RESTART = 1 ]; then
  ssh $HOST "sudo docker restart $CONTAINER >/dev/null"
  echo "restarted at $(date +%T); waiting for the districts (about a minute) ..."
  sleep 25
  ssh $HOST "i=0; until [ \$(sudo docker exec $CONTAINER sh -c 'n=0; for f in 1 2 3; do [ \$(( \$(date +%s) - \$(stat -c %Y /ot/data/logs/ai\$f.log) )) -lt 150 ] && grep -aq \"Done\\.\" /ot/data/logs/ai\$f.log && n=\$((n+1)); done; echo \$n') -ge 3 ] || [ \$i -ge 30 ]; do i=\$((i+1)); sleep 5; done; sudo docker exec $CONTAINER sh -c 'for f in ud ai1 ai2 ai3; do echo \$f tracebacks=\$(grep -aci traceback /ot/data/logs/\$f.log); done'"
else
  echo "NOT restarted: the running server still has the old code. Add --restart (or run: ssh $HOST sudo docker restart $CONTAINER)"
fi

if [ $COMMIT = 1 ]; then
  TAG=vps-$(date +%Y%m%d-%H%M)
  ssh $HOST "OLD=\$(sudo docker inspect $CONTAINER --format '{{.Image}}'); sudo docker tag \$OLD $IMAGE:vps-before-$TAG; sudo docker commit --pause=false -m 'server code push' $CONTAINER $IMAGE:$TAG >/dev/null && sudo docker tag $IMAGE:$TAG $IMAGE:vps && echo \"saved as $IMAGE:vps (previous image kept as :vps-before-$TAG)\""
else
  echo "NOT committed: a container recreate would lose this change. Add --commit once it works."
fi
