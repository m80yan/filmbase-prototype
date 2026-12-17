-- Additive nullable column for AI-estimated genre dominance shares.
-- The generation ticket named filmbase_saved_movies. The 2026-12-16 audit
-- found the live 99-film library in filmbase_public_movies, which is the
-- table the web app selects. filmbase_saved_movies answered as zero rows
-- for the anon key. This file targets the library table.
-- Applied to production on 2026-12-16 after confirmation.

alter table public.filmbase_public_movies
  add column if not exists genre_mix jsonb;
