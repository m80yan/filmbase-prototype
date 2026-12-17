# Genre mix generation report

Date: 2026-12-16. Status: migration applied and all 99 cached mixes written to `filmbase_public_movies.genre_mix`. UI is not wired. No deploy.

The first attempt stopped because `gemini-3.8-flash` returned HTTP 402, prepayment credits depleted. After credits were restored, the second run reused the five cached Grok scores and called only Gemini. Grok was not called again for these films.

## Baseline

- Branch: `feature/genre-mix-generation`
- HEAD: `a16575c` (local `main` at branch creation: "Polish library startup UX: poster fade-in, sidebar stagger reveal, and glow defaults.")
- Not branched from `cursor/preview-semantic-morph-2fbb`.
- `origin/main` is `f6321d6`, 5 commits ahead of this HEAD. Those commits are the preview UI work, and `origin/main` currently points at the same commit as `origin/cursor/preview-semantic-morph-2fbb`. This branch stays on `a16575c` so the two rounds are not stacked.
- No deploy, merge, or PR.

## Table choice

The ticket names `filmbase_saved_movies`. The live Filmbase library is `filmbase_public_movies`.

| Table | Rows visible to the anon key | `genre_mix` column | What the web app selects |
| --- | --- | --- | --- |
| `filmbase_public_movies` | 99 | present, nullable jsonb | yes |
| `filmbase_saved_movies` | 0 | absent | no |

`filmbase_saved_movies` columns exist, including `owner_id`. Zero visible rows can mean the table is empty or RLS is hiding other owners. `supabase db query --linked` opened a direct Postgres connection and then stalled, so this report does not have a privileged row count. The 99-film figure in the ticket matches `filmbase_public_movies`, which is the table `src/lib/filmbaseSupabase.ts` reads and writes.

The user confirmed the column goes on `filmbase_public_movies`. The migration file matches that choice. It is applied.

## Data audit

Project: Supabase `ascii-camera2` (`hwzvromqvpbglbivpjke`). Read-only column probe and row read. No ratings were sent to a model.

Columns that exist on both tables: `movie_id`, `title`, `year`, `genre`, `plot`, `tagline`, `imdb_rating`, `rotten_tomatoes`, `personal_rating`, `poster_url`, `poster_storage_path`, `director`, `language`, `runtime`, `cast_members`, `trailer_url`, `date_added`, `is_favorite`, `badge`, `content_rating`, `writer`, `release_date`, `country_of_origin`, `also_known_as`, `production_companies`, `box_office`, `cast_details`, `created_at`, `updated_at`.

`filmbase_saved_movies` also has `owner_id`. `filmbase_public_movies` does not.

Columns that did not exist on either table at audit time: `genres`, `overview`, `keywords`, `id`. `genre_mix` was absent then and now exists only on `filmbase_public_movies`.

Coverage on the 99 public rows:

| Field | Non-empty |
| --- | --- |
| `movie_id`, `title`, `year`, `genre` | 99/99 |
| `plot` | 98/99 |
| `tagline` | 75/99 |

The empty plot is Akira (`tt0094625`, 1988). An empty plot or tagline is sent as `(none)`. It is not filled in. `keywords` and `overview` are not available. IMDb, Rotten Tomatoes, and personal rating columns exist and are not selected by the generator.

Genre list length: 1 genre × 13, 2 × 32, 3 × 46, 4 × 7, 5 × 1. Hybrids: 86. Single-genre films will be stored as weight 100 with no model call.

Source labels are passed through unchanged. Both `Sci-Fi` (7) and `Science Fiction` (19) occur, as do `War` (15) and `War & Politics` (1). One row uses `TV Movie`, one uses `Reality`.

## Generation rules implemented

- Candidates are the stored genres only. The model cannot add or rename them.
- Each model returns 0–10 strength plus one evidence sentence. Percentages are computed in code.
- Genre order is shuffled from the film id. `--swap-order` reverses that order.
- Grok temperature is 0, with `reasoning_effort=low` when the API accepts it. Gemini 3.8 Flash ignores temperature; the script asks for `thinkingLevel=LOW` and drops that field if the API rejects it.
- Schema failures retry up to 2 times. Still-invalid output marks the film failed. No fallback weights.
- Two strengths are averaged, then rounded to 5% steps with the largest-remainder method.
- Confidence is `low` only when any absolute strength gap is greater than 2.5, or when both models have a different clear first place and each first place leads the runner-up by at least 1 point. A tie has no clear first. Alphabetical tie-breaks and smaller order changes are not disagreements. The five-film dry-run was rescored with this rule before the full run: Casablanca and Vertigo moved from low to high; Metropolis, Bambi, and Anatomy of a Murder stayed high.
- Writes, when explicitly requested with `--write`, patch only `genre_mix`, skip `manual_override=true`, and skip an unchanged `input_hash` unless `--force`.
- `--write` refuses to call models if the column is missing.

## Migration

Status: **applied** on 2026-12-16 after a separate confirmation. Recorded as `supabase_migrations.schema_migrations` version `20261216120000`, name `add_genre_mix_to_public_movies`.

File: `supabase/migrations/20261216120000_add_genre_mix_to_public_movies.sql`

```sql
alter table public.filmbase_public_movies
  add column if not exists genre_mix jsonb;
```

The column is nullable jsonb. The UI must still not select `genre_mix` until that change is requested. No deploy in this round.

## Dry-run, confirmed

Command: `node scripts/generate-genre-mix.ts --dry-run 5`

Selection: first 5 public films by `movie_id`. All five are hybrids. Grok scores came from the local cache. Gemini was called once per film and passed schema validation on the first attempt. No database write.

Result: ok 5, failed 0, skipped 0. Under the original rank-difference rule, Casablanca and Vertigo were low. Under the confirmed rule they are high, along with the other three. No strength gap in these five is greater than 2.5. Casablanca's models do not both have a first place that leads by at least 1 (Grok ties Romance and Drama at 8; Gemini's Romance lead is 0.5). Vertigo's Gemini Mystery lead over Thriller is 0.5, so the different top names do not count.

Cached Grok usage, already spent on the first attempt: input 7,953; completion 536; reasoning 1,780; about $0.0298. This run's new Gemini usage: input 1,230; output 700; about $0.0035, plus one short preflight that is not included in that total. Combined ledger in the cache summary is $0.0333 because it still counts the cached Grok tokens.

The user confirmed this dry-run, then asked for the confidence-rule change and the full cache run. Production migration stayed blocked.

### Metropolis (1927, tt0017136) — high — Sci-Fi 55 / Drama 45

Stored order: Drama, Sci-Fi. Sent order: Sci-Fi, Drama. Means: Sci-Fi 8.5, Drama 7.

| Genre | Grok | Gemini | Weight | Evidence |
| --- | --- | --- | --- | --- |
| Sci-Fi | 8 | 9 | 55 | Grok: The viewing experience is dominated by a futuristic megacity, machinery, and the robot double that embody a dystopian future. Gemini: The narrative takes place in an iconic futuristic city featuring revolutionary visual concepts of high-tech dystopia, an artificial human robot, and massive mechanical infrastructure. |
| Drama | 7 | 7 | 45 | Grok: Class conflict, forbidden love, and the plea for a mediator between workers and planners drive the emotional story throughout. Gemini: The core plot is driven by intense socio-political conflict, personal moral dilemmas, and an earnest emotional plea to bridge the class divide between labor and management. |

### Bambi (1942, tt0034492) — high — Animation 40 / Family 35 / Drama 25

Stored and sent order: Animation, Drama, Family. Means: Animation 9.5, Family 8, Drama 6.75.

| Genre | Grok | Gemini | Weight | Evidence |
| --- | --- | --- | --- | --- |
| Animation | 9 | 10 | 40 | Grok: Every scene is hand-drawn Disney animation, so the animated image is the constant form of the viewing experience. Gemini: The entire film is rendered using groundbreaking, hand-drawn traditional animation that defines every visual aspect of the forest and its creatures. |
| Family | 8 | 8 | 35 | Grok: The film is built as a gentle forest love story for a broad family audience, with cute animal characters and a clear moral coming-of-age arc. Gemini: Designed to appeal across generations, the movie blends accessible woodland characters and gentle humor suitable for all ages with universal life lessons. |
| Drama | 6 | 7.5 | 25 | Grok: Loss, coming of age, romance, and the forest fire give the story real dramatic weight, but they share the runtime with lighter pastoral and musical passages. Gemini: The story centers on serious coming-of-age emotional themes, including the traumatic loss of Bambi's mother and the struggle to survive natural and human threats. |

### Casablanca (1943, tt0034583) — high after the rule change (was low) — Romance 40 / Drama 35 / War 25

Stored order: Drama, Romance, War. Sent order: Romance, Drama, War. Means: Romance 8.25, Drama 8, War 6.

The old rule marked this low because a Romance/Drama tie sorted differently from Gemini's Romance-first order. The new rule does not. The War gap is 2.0. Neither model has a first place leading by at least 1 point.

| Genre | Grok | Gemini | Weight | Evidence |
| --- | --- | --- | --- | --- |
| Romance | 8 | 8.5 | 40 | Grok: The viewing experience centers on Rick and Ilsa's rekindled love, their Paris memories, and his final sacrifice for her. Gemini: The central narrative tension revolves around the enduring, heartbreaking love between Rick and Ilsa, culminating in their famous parting at the airport. |
| Drama | 8 | 8 | 35 | Grok: Rick's moral crisis, cynicism, and choice between personal desire and helping fugitives drive nearly every scene. Gemini: The film deals deeply with moral choices, personal sacrifice, and political disillusionment through intense, dialogue-driven character interactions. |
| War | 5 | 7 | 25 | Grok: Nazi occupation, visas, and the resistance create urgency and stakes, but combat and wartime spectacle remain background rather than the main experience. Gemini: Set directly against the backdrop of World War II, the plot's stakes hinge on the fight against fascism and the resistance movement led by Victor Laszlo. |

### Vertigo (1958, tt0052357) — high after the rule change (was low) — Thriller 35 / Mystery 35 / Romance 30

Stored and sent order: Mystery, Romance, Thriller. Means: Thriller 8, Mystery 7.25, Romance 7.25.

The old rule marked this low because Grok ranks Thriller first and Gemini ranks Mystery first. The new rule does not: Gemini's Mystery lead is 0.5, below 1, and the Mystery gap is exactly 2.5. Equal 35 weights still break toward Thriller because its mean is higher.

| Genre | Grok | Gemini | Weight | Evidence |
| --- | --- | --- | --- | --- |
| Thriller | 8 | 8 | 35 | Grok: Hitchcock's suspense, dread, and psychological tension dominate the viewing experience from the opening vertigo sequence through the climax. Gemini: Hitchcock sustains intense psychological tension and suspense, heavily driven by Scottie's debilitating acrophobia and the chilling unfolding of the deception. |
| Mystery | 6 | 8.5 | 35 | Grok: Scottie's investigation and the Madeleine/Judy revelations structure the plot, but the film prioritizes psychological unease over puzzle-solving. Gemini: The narrative is primarily structured around Scottie investigating the strange behavior and alleged possession of Madeleine, followed by the revelation of the complex murder scheme. |
| Romance | 7 | 7.5 | 30 | Grok: Scottie's obsessive love for the woman he trails drives the emotional arc and much of the film's haunting power. Gemini: The emotional core of the film hinges on Scottie's tragic, all-consuming, and obsessive romantic fixation on Madeleine and later Judy. |

### Anatomy of a Murder (1959, tt0052561) — high — Drama 60 / Mystery 40

Stored and sent order: Drama, Mystery. Means: Drama 8.5, Mystery 6.

| Genre | Grok | Gemini | Weight | Evidence |
| --- | --- | --- | --- | --- |
| Drama | 8 | 9 | 60 | Grok: The film is experienced primarily as a tense courtroom and character drama about a lawyer, a soldier, and the emotional stakes of a murder defense. Gemini: The film functions predominantly as a tense, realistic courtroom drama detailing the complex legal maneuvers and moral ambiguities involved in trying a murder case. |
| Mystery | 6 | 6 | 40 | Grok: Uncertainty about what really happened, the rape claim, and the temporary-insanity defense keeps the truth of the case actively in question throughout the trial. Gemini: The narrative relies heavily on unraveling conflicting testimonies, the true nature of the alleged rape, and whether the defendant's claim of temporary insanity is genuine or fabricated. |

## Checks

- `npm test` (`vitest run`): 12 files, 37 tests passed.
- `npm run build`: passed (`vite build`).
- `npm run lint` (`tsc --noEmit`) still fails on pre-existing errors in `App.tsx`, `FilmDnaOverlay.tsx`, `LibraryLoadingWall.tsx`, `supabaseClient.ts`, and the Deno edge functions. No new errors in the genre-mix files.

## Changed files

- `.gitignore` ignores `scripts/.genre-mix-cache/`
- `src/lib/genreMix.ts`
- `src/lib/genreMix.test.ts`
- `scripts/generate-genre-mix.ts`
- `supabase/migrations/20261216120000_add_genre_mix_to_public_movies.sql`
- `docs/genre-mix-generation-report.md`

`.env.genre` is already ignored by `.env*` and is not part of the change. Cache files stay local.

## Full run

Command: `node scripts/generate-genre-mix.ts --cache-only`

99/99 films are in `scripts/.genre-mix-cache/`. 86 hybrids were scored by both models. 13 single-genre films are stored as weight 100 with no model call. No row was written to Supabase.

One film, Alita: Battle Angel (`tt0437086`), failed the first pass because two model writes raced on the same cache temp file. Both scores were already on disk. A cache-only rerun built its mix without calling the models again. Cache writes are now serialized.

Every stored mix sums to 100 in 5-point steps.

Film-call ledger, including the earlier dry-run tokens that remain in the cache: Grok input 136,516, completion 9,886, reasoning 30,771; Gemini input 20,988, output 12,648. Cost **$0.580**. Short preflight prompts are outside that ledger.

### Weight distribution

Counts are genre slots, not films. 248 slots across 99 films.

| Weight | Slots |
| --- | --- |
| 10 | 1 |
| 15 | 5 |
| 20 | 17 |
| 25 | 26 |
| 30 | 36 |
| 35 | 57 |
| 40 | 33 |
| 45 | 21 |
| 50 | 14 |
| 55 | 14 |
| 60 | 8 |
| 70 | 1 |
| 80 | 1 |
| 85 | 1 |
| 100 | 13 |

Primary weight, one per film: 35 × 22, 40 × 21, 55 × 14, 100 × 13, 60 × 8, 45 × 7, 50 × 7, 30 × 2, 25 × 2, and one each of 70, 80, and 85.

### Low confidence

3 films. Casablanca and Vertigo are high under the new rule and are not in this list.

| Film | Weights | Why low |
| --- | --- | --- |
| Lina Braake (1975, tt0071758) | Comedy 50 / Drama 50 | Clear firsts differ. Grok: Comedy 8 leads Drama 6 by 2. Gemini: Drama 8 leads Comedy 7 by 1. |
| Gladiator (2000, tt0172495) | Drama 40 / Action 40 / Adventure 20 | Adventure gap is 3. Grok 3, Gemini 6. |
| Mr. Stink (2012, tt2428246) | Family 40 / Comedy 35 / TV Movie 25 | TV Movie gap is 5. Grok 3, Gemini 8. |

## Stability

Command: `node scripts/generate-genre-mix.ts --stability 10`

Seed `genre-mix-stability-2026-12-16`, fixed before the draw. The ten hybrids are Metropolis, Anatomy of a Murder, Rosemary's Baby, The Arrows of Robin Hood, Miracles Still Happen, Das Boot, Ghost in the Shell, Gattaca, The Promise, and PSYCHO-PASS: The Movie. Same-order reruns and order-swapped reruns are in `scripts/.genre-mix-cache/stability/` and do not replace the library cache.

Same-order rerun: 10/10 films kept every weight. Maximum drift is 0, so the share within 5 points is **10/10**.

Order swap: the descending genre sequence stayed the same for **9/10**. The exception is The Promise (2011, tt1692202). Both passes stay at War & Politics 50 / Drama 50. The same-order rerun lists War & Politics first; the swapped-order rerun lists Drama first. The means moved, and the tie-break followed them. Neither genre leads.

Extra stability spend: Grok input 31,790, completion 2,174, reasoning 6,858; Gemini input 4,906, output 2,695. Cost **$0.132**. Combined with the library ledger, about **$0.712**, plus the short preflight prompts.

## Production write

The anon key can select every public row, but the update policy `public movies update` is `authenticated` only. A PostgREST PATCH of `genre_mix` with the anon key returned 200 and zero rows, so nothing was written that way. RLS was not changed.

The 99 cached objects were then applied with one `UPDATE` that sets only `genre_mix`. The `WHERE` clause skips `manual_override = true`. None of the 99 rows had that flag. Updated count: **99**. Skipped: **0**.

Before and after, `md5((to_jsonb(row) - 'genre_mix')::text)` matched for all 99 rows. No other column changed. There is no trigger on the table.

Verification after the write:

| Check | Result |
| --- | --- |
| `genre_mix` non-null | 99/99 |
| Stored object equals the local cache | 99/99 |
| Weights are 5% steps and sum to 100 | 99/99 |
| Casablanca (`tt0034583`) | Romance 40 / Drama 35 / War 25, confidence high. Matches the confirmed dry-run. |
| Vertigo (`tt0052357`) | Thriller 35 / Mystery 35 / Romance 30, confidence high. Matches the confirmed dry-run. |
| Low confidence | 3: Lina Braake (`tt0071758`), Gladiator (`tt0172495`), Mr. Stink (`tt2428246`). Each is `confidence=low`. |

## Not done

- Idempotency second-run skip, and a real `manual_override=true` row. This write found no override, so that skip was not exercised.
- Ten-film human spot-check of known hybrids. The stability sample above is the automatic check, not that review.
- UI field wiring and deploy.
- Deleting `.env.genre` and clearing the launchctl variables. That waits until acceptance is finished.
