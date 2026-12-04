#!/bin/bash
# 连续跑 1 小时 monkey（每键 500ms，模拟真人操作）
# 用法：bash test/run_monkey_1h.sh [起始 seed] [秒数]
set -u
cd "$(dirname "$0")"
export PYTHONPATH="$(cd .. && pwd)${PYTHONPATH:+:$PYTHONPATH}"
SEED=${1:-11}
SECS=${2:-3600}
LOG=/tmp/monkey1h.log
: > "$LOG"
END=$((SECONDS + SECS))

health() {
  curl -s -o /dev/null --max-time 2 http://127.0.0.1:9337/json || return 1
  return 0
}

relaunch() {
  fuser -k 9337/tcp 2>/dev/null
  sleep 2
  nohup chromium --headless=new --remote-debugging-port=9337 --remote-allow-origins='*' \
    --user-data-dir=/tmp/cdp-e2e --disable-dev-shm-usage --disable-crash-reporter \
    --disable-breakpad --no-first-run "http://127.0.0.1:8790/" >/tmp/chromium.log 2>&1 &
  sleep 5
}

while [ $SECONDS -lt $END ]; do
  if ! health; then
    echo "!! chromium 挂了，重启" >> "$LOG"
    relaunch
  fi
  MONKEY_DEBUG=1 timeout 150 python3 -u monkey.py --keys 60 --seed "$SEED" --wait 0.5 >> "$LOG" 2>&1
  echo "---- seed $SEED exit=$? elapsed=${SECONDS}s ----" >> "$LOG"
  SEED=$((SEED + 1))
done
echo "ALLDONE ${SECS}s" >> "$LOG"
