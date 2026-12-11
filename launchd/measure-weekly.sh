#!/bin/zsh
# Runs on the mini, so the measure reads the repos with the mini's gh login and no CI secret holds a token.
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/bin:/bin
base=$HOME/.measure
remote=https://github.com/eunadai/ci.git
mkdir -p "$base"
# Both name private repositories, so they live only here: the config and the repo the measures go to.
config=$base/measure.json
measures_remote=$(<"$base/measures-remote")

if [[ -d $base/ci ]]; then
  git -C "$base/ci" fetch --quiet origin "${MEASURE_REF:-main}"
  git -C "$base/ci" reset --quiet --hard FETCH_HEAD
else
  git clone --quiet --branch "${MEASURE_REF:-main}" "$remote" "$base/ci"
fi

rm -rf "$base/measures"
if ! git clone --quiet --depth 1 "$measures_remote" "$base/measures" 2>/dev/null; then
  git init --quiet -b main "$base/measures"
  git -C "$base/measures" remote add origin "$measures_remote"
fi

MEASURE_GITHUB_TOKEN=$(gh auth token)
export MEASURE_GITHUB_TOKEN
if [[ -r $base/linear-key ]]; then
  LINEAR_API_KEY=$(<"$base/linear-key")
  export LINEAR_API_KEY
fi

cd "$base/ci"
MEASURE_CONFIG=$config OUT_DIR="$base/measures" nice -n 19 node dist/measure.mjs

cd "$base/measures"
git add -A
git commit --quiet -m "Medida de $(date +%F)"
git push --quiet origin HEAD:main
