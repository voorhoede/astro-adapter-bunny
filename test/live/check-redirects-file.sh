#!/bin/zsh
# usage: check-redirects-file.sh <dist dir>   the site's _redirects and _headers are in the script, not in the files
D=$1; pass=0; fail=0
ok() { if eval "$2"; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL $1"; fi; }
S=$D/index.js
ok "no _redirects in the files" "[ ! -e $D/client/_redirects ]"
ok "no _headers in the files" "[ ! -e $D/client/_headers ]"
ok "site redirect in script" "grep -qF '^/from-redirects-file\$' $S"
ok "site header in script" "grep -qF 'X-From-Headers-File' $S"
ok "no meta refresh pages" "[ ! -e $D/client/old.html ] && [ ! -e $D/client/old/index.html ] && [ ! -e $D/client/old-blog/a/index.html ] && [ ! -e $D/client/old-blog/a.html ]"
echo "[redirects file] passed $pass, failed $fail"
