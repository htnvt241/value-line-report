#!/bin/sh
# 每次修改網站後執行：在 index.html 與所有 js 的 import 網址加上新版本號，
# 讓瀏覽器不會拿到「新網頁＋舊程式」的組合（GitHub Pages 讓瀏覽器暫存檔案約 10 分鐘）
cd "$(dirname "$0")/.." || exit 1
V=$(date +%Y%m%d%H%M)
sed -i -E "s#(href=\"style\.css)(\?v=[0-9]+)?\"#\1?v=$V\"#; s#(src=\"js/main\.js)(\?v=[0-9]+)?\"#\1?v=$V\"#" index.html
[ -f compare.html ] && sed -i -E "s#(href=\"style\.css)(\?v=[0-9]+)?\"#\1?v=$V\"#; s#(src=\"js/compare\.js)(\?v=[0-9]+)?\"#\1?v=$V\"#" compare.html
sed -i -E "s#(import\('\./[a-z0-9-]+\.js)(\?v=[0-9]+)?'#\1?v=$V'#g" js/*.js
sed -i -E "s#(from '\./[a-z0-9-]+\.js)(\?v=[0-9]+)?'#\1?v=$V'#g" js/*.js
echo "version $V"
