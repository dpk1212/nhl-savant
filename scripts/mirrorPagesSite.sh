#!/usr/bin/env bash
#
# Publish a second copy of the live site for a second address.
#
# GitHub Pages serves one custom domain per repo. nhlsavant.com stays on
# this repo's gh-pages. This script copies what gh-pages serves into a
# publish-only repo whose Pages site answers on the second address. The
# copy is byte-for-byte the same tree with one file changed: CNAME.
#
# Usage:  bash scripts/mirrorPagesSite.sh <path to a gh-pages clone>
#
#   SITE_MIRROR_REPO        owner/name of the publish-only repo
#   SITE_MIRROR_CNAME       domain written into CNAME on the copy
#   SITE_MIRROR_DEPLOY_KEY  private SSH deploy key with write on that repo
#
# Any of the three missing: prints one line and exits 0. The copy is an
# extra, so an unset secret must never fail a cycle.
#
# The source clone is read, never changed. The tree is built in a
# throwaway index and committed with no parent, so HEAD, the index, and
# the working tree of the clone stay as the fetch loop left them. The
# only thing added to it is a handful of loose objects.
#
# Source is refs/remotes/origin/gh-pages, i.e. what was last pushed to or
# fetched from gh-pages, not a local commit that failed to push.
#
# Exit 0: pushed, already current, Pages busy, or not configured.
# Exit 1: could not read the source or reach the copy.
#
# Test hooks (never set in the workflow):
#   SITE_MIRROR_REMOTE      push here instead of GitHub over SSH
#   SITE_MIRROR_SKIP_IDLE   1 = skip the Pages-busy check

set -u
set +x

SRC="${1:-}"
REPO="${SITE_MIRROR_REPO:-}"
CNAME_VALUE="${SITE_MIRROR_CNAME:-}"
KEY="${SITE_MIRROR_DEPLOY_KEY:-}"
REMOTE="${SITE_MIRROR_REMOTE:-}"
SRC_REF="${SITE_MIRROR_SOURCE_REF:-refs/remotes/origin/gh-pages}"
BRANCH="gh-pages"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

say() { echo "mirrorPagesSite: $*"; }

if [ -z "$REPO" ] || [ -z "$CNAME_VALUE" ]; then
  say "not configured (repo or domain unset) — skipping"
  exit 0
fi
if [ -z "$KEY" ] && [ -z "$REMOTE" ]; then
  say "no deploy key — skipping"
  exit 0
fi

if ! printf '%s' "$REPO" | grep -Eq '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$'; then
  say "bad repo name"
  exit 1
fi
# A CNAME file holds one bare hostname. Anything else would detach the
# custom domain on the copy.
if ! printf '%s' "$CNAME_VALUE" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'; then
  say "bad domain for CNAME"
  exit 1
fi

if [ -z "$SRC" ] || ! git -C "$SRC" rev-parse --git-dir >/dev/null 2>&1; then
  say "source is not a git clone"
  exit 1
fi
src_commit="$(git -C "$SRC" rev-parse --verify -q "${SRC_REF}^{commit}" 2>/dev/null || true)"
if [ -z "$src_commit" ]; then
  say "source has no ${SRC_REF}"
  exit 1
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/site-mirror.XXXXXX")" || { say "mktemp failed"; exit 1; }
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

# Bounded network calls. A hung SSH session must not eat a cycle.
net() {
  if command -v timeout >/dev/null 2>&1; then
    timeout 150 "$@"
  else
    "$@"
  fi
}

if [ -z "$REMOTE" ]; then
  REMOTE="git@github.com:${REPO}.git"
  ( umask 077; printf '%s\n' "$KEY" > "$WORK/key" )
  # GitHub's published host keys (api.github.com/meta, ssh_keys). Pinned
  # so the push fails rather than trusting an unknown host.
  cat > "$WORK/known_hosts" <<'EOF'
github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl
github.com ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEmKSENjQEezOmxkZMy7opKgwFB9nkt5YRrYMjNuG5N87uRgg6CLrbo5wAdT/y6v0mKV0U2w0WZ2YB/++Tpockg=
github.com ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQCj7ndNxQowgcQnjshcLrqPEiiphnt+VTTvDP6mHBL9j1aNUkY4Ue1gvwnGLVlOhGeYrnZaMgRK6+PKCUXaDbC7qtbW8gIkhL7aGCsOr/C56SJMy/BCZfxd1nWzAOxSDPgVsmerOBYfNqltV9/hWCqBywINIR+5dIg6JTJ72pcEpEjcYgXkE2YEFXV1JHnsKgbLWNlhScqb2UmyRkQyytRLtL+38TGxkxCflmO+5Z8CSSNY7GidjMIZ7Q4zMjA2n1nGrlTDkzwDCsw+wqFPGQA179cnfGWOWRVruj16z6XyvxvjJwbz0wQZ75XK5tKSb7FNyeIEs4TT4jk+S4dhPeAUC5y+bDYirYgM4GC7uEnztnZyaVWQ7B381AK4Qdrwt51ZqExKbQpTUNn+EjqoTwvqNj4kqx5QUCI0ThS/YkOxJCXmPUWZbhjpCg56i+2aB6CmK2JGhn57K5mj0MNdBXA4/WnwH6XoPWJzK5Nyu2zB3nAZp+S5hpQs+p1vN1/wsjk=
EOF
  export GIT_SSH_COMMAND="ssh -i $WORK/key -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$WORK/known_hosts -o ConnectTimeout=20"
fi

# Same tree as the source, CNAME swapped. Throwaway index: the clone's
# own index is not opened.
tree="$(
  export GIT_INDEX_FILE="$WORK/index"
  git -C "$SRC" read-tree "$src_commit" || exit 1
  blob="$(printf '%s\n' "$CNAME_VALUE" | git -C "$SRC" hash-object -w --stdin)" || exit 1
  git -C "$SRC" update-index --add --cacheinfo "100644,${blob},CNAME" || exit 1
  git -C "$SRC" write-tree
)"
if [ -z "$tree" ]; then
  say "could not build the tree"
  exit 1
fi

if ! tip_line="$(net git -C "$SRC" ls-remote "$REMOTE" "refs/heads/${BRANCH}" 2>"$WORK/ls.err")"; then
  say "cannot reach ${REPO}: $(head -c 300 "$WORK/ls.err" | tr '\n' ' ')"
  exit 1
fi
tip="$(printf '%s' "$tip_line" | cut -f1)"

# Nothing changed since the last copy: no push, so no Pages build.
if [ -n "$tip" ] && git -C "$SRC" cat-file -e "${tip}^{commit}" 2>/dev/null; then
  tip_tree="$(git -C "$SRC" rev-parse "${tip}^{tree}" 2>/dev/null || true)"
  if [ "$tip_tree" = "$tree" ]; then
    say "already current (${tip:0:10})"
    exit 0
  fi
fi

# Same rule as the main site: a push on top of an in-flight Pages deploy
# cancels it, and enough of those freeze the CDN (2026-10-05). The token
# here belongs to the other repo, so a failed lookup means "unknown", not
# "busy" — pushes are a full cycle apart, so unknown goes ahead.
if [ "${SITE_MIRROR_SKIP_IDLE:-}" != "1" ] && [ -f "$SCRIPT_DIR/pagesDeployIdle.js" ] \
    && command -v node >/dev/null 2>&1; then
  if ! GH_REPO="$REPO" PAGES_IDLE_FAIL_OPEN=1 node "$SCRIPT_DIR/pagesDeployIdle.js" --check; then
    say "Pages deploy in flight on ${REPO} — skipping this cycle"
    exit 0
  fi
fi

commit="$(
  GIT_AUTHOR_NAME="GitHub Actions" GIT_AUTHOR_EMAIL="actions@github.com" \
  GIT_COMMITTER_NAME="GitHub Actions" GIT_COMMITTER_EMAIL="actions@github.com" \
  git -C "$SRC" commit-tree "$tree" \
    -m "Mirror ${src_commit:0:10} [$(date -u +'%Y-%m-%d %H:%M:%S UTC')]"
)"
if [ -z "$commit" ]; then
  say "could not write the commit"
  exit 1
fi

# One commit, no history: the copy holds only what is live.
if ! net git -C "$SRC" push -q -f "$REMOTE" "${commit}:refs/heads/${BRANCH}" 2>"$WORK/push.err"; then
  say "push to ${REPO} failed: $(head -c 300 "$WORK/push.err" | tr '\n' ' ')"
  exit 1
fi
say "pushed ${commit:0:10} to ${REPO} (source ${src_commit:0:10}, CNAME ${CNAME_VALUE})"
exit 0
