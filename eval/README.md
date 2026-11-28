# Detection evaluation

`npm run eval:detection -- <case-dir> [--providers claude,gemini,mock] [--json]`

Each case is a folder with one sub-folder of photos per room and a `truth.json` with the real inventory
(catalog keys from `src/lib/volume/defaults.ts`). The script runs the same pipeline as production (quality filter
→ detection → verification pass → dedupe) for each provider and reports matched / missing / invented items,
precision and recall, m³ error against the truth (and whether the truth falls inside the predicted range), and
cost and time per quote. Results are saved as `results-*.json` in the case folder (git-ignored).

`example-house/` uses synthetic images so the script can run anywhere (mock mode). Real models will not find
furniture in them: for a meaningful comparison, add cases with real customer photos (with permission) and an
inventory checked on moving day.
