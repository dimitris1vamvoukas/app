-- Quote analysis bookkeeping.
-- audio_notes.processed_at: the transcript's inventory adjustments were applied (so re-running the analysis
-- never applies them twice).
alter table public.audio_notes add column processed_at timestamptz;
alter table public.audio_notes add column transcription_error text;
alter table public.quotes add column analysed_at timestamptz;
