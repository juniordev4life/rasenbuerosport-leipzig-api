-- Migration 028: Underdog joker on the game row
--
-- A side with at most 40 % win chance may pull a joker before kick-off: the
-- whole match then counts double in League-ELO v2 (both sides, duo rating
-- included). The joker must live on the game, because every recompute
-- replays all games and would otherwise lose it.
--
--   joker_side       'home' | 'away' - the underdog side that pulled it
--   joker_player_id  the player on that side whose weekly quota it uses
--
-- Both are NULL (no joker) or both set. ON DELETE SET NULL is kept for
-- consistency with created_by; no code path deletes profiles today, and one
-- that did would have to remove the joker first because of the CHECK.
--
-- Additive only. Apply BEFORE deploying the API release that reads it.

ALTER TABLE games
	ADD COLUMN IF NOT EXISTS joker_side TEXT
		CHECK (joker_side IN ('home', 'away')),
	ADD COLUMN IF NOT EXISTS joker_player_id TEXT
		REFERENCES profiles(id) ON DELETE SET NULL;

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'games_joker_both_or_none'
	) THEN
		ALTER TABLE games ADD CONSTRAINT games_joker_both_or_none
			CHECK ((joker_side IS NULL) = (joker_player_id IS NULL));
	END IF;
END $$;

-- Weekly quota: jokers per player in a time range.
CREATE INDEX IF NOT EXISTS idx_games_joker_player_played_at
	ON games (joker_player_id, played_at)
	WHERE joker_player_id IS NOT NULL;
