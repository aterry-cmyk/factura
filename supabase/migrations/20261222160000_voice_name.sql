
-- The voice Loro speaks with, picked by ear in Settings (an Azure voice name from lib/voice.ts
-- VOICE_CHOICES). Null: the country's woman's or man's voice, as before. Idempotent.
alter table settings add column if not exists voice_name text check (voice_name is null or char_length(voice_name) <= 80);
