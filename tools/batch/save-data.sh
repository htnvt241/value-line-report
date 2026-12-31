#!/bin/bash
# 存檔並推上 main。傍晚通知（tw-evening）和平常批次（tw-alerts）可能同時在跑，兩邊都會改下面這幾個檔：
#   evening：以自己的為準（當天收盤、通知紀錄）
#   batch  ：執行期間如果 main 上的這些檔被更新過，就保留 main 的，只存自己算好的財報
MODE=$1; MSG=$2
SHARED="data/tw-alerts.json data/thermo-index.json data/tw-universe-src.json data/week-close.json data/notify-state.json data/tw-shares.json"
git config user.name "tw-alerts bot"
git config user.email "actions@users.noreply.github.com"
BASE=$(git rev-parse HEAD)
TMP=$(mktemp -d); git add data/
if git diff --cached --quiet; then echo "沒有變動"; exit 0; fi
git diff --cached --name-only | while read -r f; do mkdir -p "$TMP/$(dirname "$f")"; cp "$f" "$TMP/$f"; done
for i in 1 2 3 4 5; do
  git fetch -q --depth=1 origin main && git reset -q --hard origin/main
  cp -r "$TMP/data" .
  if [ "$MODE" = batch ] && [ "$(git rev-parse origin/main)" != "$BASE" ]; then
    git fetch -q --depth=1 origin "$BASE" 2>/dev/null
    for f in $SHARED; do
      if ! git diff --quiet "$BASE" origin/main -- "$f"; then git checkout -q origin/main -- "$f"; echo "保留 main 上較新的 $f"; fi
    done
  fi
  git add data/
  if git diff --cached --quiet; then echo "沒有變動"; exit 0; fi
  git commit -q -m "$MSG" && git push -q origin HEAD:main && { echo "已存檔"; exit 0; }
  sleep 4
done
echo "存檔失敗"; exit 1
