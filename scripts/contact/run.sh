#!/usr/bin/env bash
# run.sh <scratch copy of the game, with node_modules> <output folder> [folder to take the *-lab.ts files from]
# Plays the matrix and every lab twice, recorder off then on. Never run it in a git checkout: it writes test files.
# To compare two versions, give both runs the same labs folder, then use compare.py.
set -u; here=$(cd "$(dirname "$0")" && pwd); game=$(cd "$1" && pwd); mkdir -p "$2"; O=$(cd "$2" && pwd); labs=$(cd "${3:-$1/scripts}" && pwd)
cd "$game"; [ "$(git rev-parse --is-inside-work-tree 2>/dev/null)" = true ] && { echo "Use a scratch copy, not a git checkout"; exit 2; }
mkdir -p scripts/contact; cp "$here"/*.ts scripts/contact/
R=node_modules/.bin/rolldown
$R scripts/contact/cases.ts -d .lab/c-cases -p node -f esm >/dev/null 2>&1; node .lab/c-cases/cases.js "$O/cases.json"
$R scripts/contact/matrix.ts -d .lab/c-matrix -p node -f esm >"$O/build.log" 2>&1
for f in rail controls physics terrain snowball impact alpine; do
  awk '/^const \{ Rider.*import\(.*rider\/rider/ && !d {print "const __rec = await import(\"./contact/recorder\");"; print; print "__rec.newCase(process.env.LAB!); __rec.attach(Rider); process.on(\"exit\", () => __rec.finish(process.env.LAB!));"; d=1; next} {print}' "$labs/$f-lab.ts" > "scripts/$f-rec.ts"
  $R "scripts/$f-rec.ts" -d ".lab/c-$f" -p node -f esm >>"$O/build.log" 2>&1; done
export O
one() { n=$1; export REC=$2 TRACE=$O/$1.$2.json LAB=$1 CASES=$O/cases.json; case $n in matrix30) export FPS=30;; matrix120) export FPS=120;; nudge) export NUDGE=1;; *touch) export TOUCH=1;; esac
  f=${n%touch}; case $n in matrix*|nudge) js=.lab/c-matrix/matrix.js;; *) js=.lab/c-$f/$f-rec.js;; esac
  node "$js" >"$O/$n.$REC.txt" 2>&1; echo "$n $REC exit $?" >>"$O/exits.txt"; }
export -f one; : >"$O/exits.txt"
{ for n in ${ONLY:-matrix snowball impact impacttouch rail alpine alpinetouch matrixtouch controls physics terrain}; do echo "$n on"; echo "$n off"; done; for n in matrix30 matrix120 nudge; do echo "$n off"; done; } | xargs -P 3 -L1 bash -c 'one $0 $1'
grep -v 'exit 0' "$O/exits.txt" && exit 1; echo "all runs exited 0"
