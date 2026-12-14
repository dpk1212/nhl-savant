# Agent guidance — SharpFlow (nhl-savant)

This repo is the SharpFlow site (`sharpflowhq.com`). Follow the rules below for any agent working here (Cursor / Grok Build cloud agents included).

## UI / visual design work (required)

For **any** UI, page, component, layout, or visual design task, agents **must**:

1. **Load `frontend-design` first** (`.cursor/skills/frontend-design/SKILL.md`) and let it set aesthetic direction — composition, typography intent, restraint, and anti-generic critique.
2. **Use `ui-ux-pro-max`** (`.cursor/skills/ui-ux-pro-max/SKILL.md`) for stack-specific notes, font pairing / palette **lookups**, chart choice, and its accessibility rules. Run the vendored search script from the repo root, for example:
   ```bash
   python3 .cursor/skills/ui-ux-pro-max/scripts/search.py "focus contrast" --domain ux
   python3 .cursor/skills/ui-ux-pro-max/scripts/search.py "dashboard charts" --domain chart
   python3 .cursor/skills/ui-ux-pro-max/scripts/search.py "list virtualization" --stack react
   ```
3. **Precedence when the skills disagree** (they do — e.g. on purple defaults):
   - **Look / aesthetic direction:** `frontend-design` wins.
   - **Accessibility / UX checks:** `ui-ux-pro-max` wins.
   - **Brand tokens:** SharpFlow's existing brand in this codebase wins over both skills' category-default palettes and fonts. Do **not** let Pro Max product palettes override SharpFlow navy / cream / gold or the fonts already in use.
4. **Respect SharpFlow brand** as implemented today (see `src/index.css`, `src/components/brand/`, `brand/README.md`):
   - Navy bases: `#0B0F1F`, `#0A0E27`, `#151923`
   - Gold accents: `#D4AF37`, `#F5B82E`
   - Light / cream text: `#F8FAFC` (and muted slate text tokens)
   - Type: Inter as used in the app / brand lockup tooling
5. **Screenshot before opening a PR:** render the result at **mobile 390px** and **desktop 1440px** widths, fix anything wrong you see, and **attach those screenshots to the PR**.

Skip this section for pure backend, data, scripts, or non-visual work.

## Other notes

- Project skills live under `.cursor/skills/<name>/SKILL.md` (also discoverable as `.agents/skills/` per Cursor docs; this repo uses `.cursor/skills/`).
- Task subagents use Grok unless Dale overrides — see `.cursor/rules/subagent-model-grok.mdc`.
