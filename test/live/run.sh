#!/bin/bash
# Live checks against throwaway bunny.net resources (see test/live/.env.example).
# usage: test/live/run.sh [regress|formats|trailing|errors|manifest|base|csp]...  (no argument runs all)
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

prerender_index() { sed -i.bak "1s/^---$/---\nexport const prerender = true;/" $1/src/pages/index.astro && rm -f $1/src/pages/index.astro.bak; }

static_app() {
  local dir=$WORK/$1; rm -rf $dir && mkdir -p $dir
  cp -R $LIVE/fixtures/static/. $dir/
  ln -s $ROOT/test/adapter-test/node_modules $dir/node_modules
  echo '{"name":"static-app","type":"module","private":true}' > $dir/package.json
  echo "import { defineConfig } from 'astro/config';\nimport bunny from 'astro-adapter-bunny';\nexport default defineConfig({ adapter: bunny(), $2 });" > $dir/astro.config.mjs
  echo $dir
}

suite_regress() { deploy $ROOT/test/adapter-test && bash $LIVE/regress.sh; }

suite_formats() {
  for f in file preserve; do
    local dir=$(variant $f "build: { format: '$f' }," formats)
    prerender_index $dir
    deploy $dir && bash $LIVE/format-routes.sh $f
  done
}

suite_trailing() {
  for m in always never; do
    deploy $(variant $m "build: { format: 'directory' }, trailingSlash: '$m',") && bash $LIVE/trailing-slash.sh $m
  done
}

suite_errors() {
  local dir=$(variant errors "" errors)
  storage_404 /404.html
  deploy $dir && bash $LIVE/error-pages.sh root
  dir=$(variant errors-base "base: '/docs'," errors)
  storage_404 /docs/404.html
  BASE_PATH=/docs deploy $dir && P=/docs bash $LIVE/error-pages.sh base
  storage_404 ""
}

suite_manifest() {
  build $ROOT/test/adapter-test >/dev/null
  python3 -I $LIVE/check-manifest.py $ROOT/test/adapter-test ssr
  bash $LIVE/check-redirects-file.sh $ROOT/test/adapter-test/dist
  local dir=$(static_app static "build: { inlineStylesheets: 'never' }")
  build $dir >/dev/null; python3 -I $LIVE/check-manifest.py $dir static
  dir=$(static_app static-redirects "redirects: { '/old': '/about' }")
  build $dir >/dev/null; python3 -I $LIVE/check-manifest.py $dir static-redirects
  dir=$(variant outdir "build: { format: 'file' }, outDir: 'build',")
  build $dir >/dev/null; python3 -I $LIVE/check-manifest.py $dir outdir
}

suite_base() {
  local dir=$(variant base "base: '/docs',")
  BASE_PATH=/docs deploy $dir && bash $LIVE/base.sh base
  grep -qE '^/docs/old +/about +301$' $dir/dist/client/_redirects && echo "[base redirects file] ok" || echo "FAIL base redirects file"
  python3 -I -c "import json,sys;m=json.load(open('$dir/.bunny/build.json'));print('[base manifest] ok' if m['astroAdapterBunny'].get('base')=='/docs' else 'FAIL base manifest')"
}

suite_csp() {
  local dir=$(variant csp "security: { csp: true },")
  deploy $dir
  python3 -I $LIVE/header-rules.py $BUNNY_TEST_PULL_ZONE_ID $dir/dist/client/_headers; settle
  bash $LIVE/csp.sh csp live
  rules_down
}

# The test app uses the package's built exports in dist/.
(cd $ROOT && npm run build >/dev/null) || exit 1

suites=("$@")
(( ${#suites[@]} )) || suites=(regress formats trailing errors manifest base csp)
for s in "${suites[@]}"; do echo "== $s"; suite_$s; done

# Leave the zone on the test app, from the root, without rules.
rules_down; storage_404 ""
deploy $ROOT/test/adapter-test >/dev/null
