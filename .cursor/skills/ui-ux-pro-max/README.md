# ui-ux-pro-max (vendored)

UI UX Pro Max Agent Skill (search script + CSV data + references), vendored for SharpFlow / nhl-savant so every Cursor / Grok Build cloud agent can run it from this repo.

| | |
|---|---|
| Source | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill |
| Upstream commit | `dc798091282c826f85948d65968ac75492e62b9d` |
| License | MIT — see `LICENSE` |

Vendored from upstream `.claude/skills/ui-ux-pro-max/` (self-contained `scripts/`, `data/`, `references/`). The search tool resolves data relative to the script (`Path(__file__).parent.parent / "data"`), so it works from this folder with no install step.

## Run from repo root

```bash
python3 .cursor/skills/ui-ux-pro-max/scripts/search.py "<query>" --domain <domain>
```

Requires Python 3 (stdlib only). Prefer `python3` on this project's Linux / cloud agents.

Repo-specific precedence rules (frontend-design wins on look; Pro Max wins on accessibility; SharpFlow brand wins over both for palette/fonts) live in `AGENTS.md` and `.cursor/rules/frontend-ui-skills.mdc`.
