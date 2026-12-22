#!/bin/zsh
# usage: csp.sh <variant> [live]   the build of a site with security.csp, and its pages as the script answers them
source ${0:A:h}/lib.sh
setopt no_nomatch
D=$WORK/$1/dist
ok() { if eval "$2"; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL $1"; fi; }
ok "no _headers in the files" "[ ! -e $D/client/_headers ]"
ok "no meta csp" "! grep -rqi 'http-equiv=\"content-security-policy\"' $D/client"
ok "policies in script" "grep -q '\"/about\": {' $D/index.js && grep -q '\"/island\": {' $D/index.js"
ok "fallbacks not listed" "! grep -q '\"/nl/about\": {' $D/index.js"
if [ -n "$2" ]; then
  csp() { curl -s -m 30 -D - -o /dev/null "$1" | grep -i '^content-security-policy' | sed 's/^[^:]*: //' | tr -d '\r'; }
  ok "about header" "[ -n \"\$(csp $H/about/?$(t))\" ]"
  ok "about header from the cache" "csp $H/about/ >/dev/null; [ -n \"\$(csp $H/about/)\" ]"
  ok "island differs" "[ -n \"\$(csp $H/island/?$(t))\" ] && [ \"\$(csp $H/island/?$(t))\" != \"\$(csp $H/about/?$(t))\" ]"
  ok "site header too" "curl -s -m 30 -D - -o /dev/null $H/about/?$(t) | grep -qi '^x-from-headers-file: yes'"
  ok "on-demand keeps its own" "[ -n \"\$(csp $H/products/42?$(t))\" ] && [ \"\$(csp $H/products/42?$(t))\" != \"\$(csp $H/island/?$(t))\" ]"
fi
report "csp $1"
