-- Migration 029: Controller colour per player
--
-- In 2v1/2v2 FC27 marks each human's player with a coloured triangle
-- (yellow, cyan, pink, purple). The capture pipeline detects goals per colour;
-- the lobby records which person held which colour so that "pink scored"
-- becomes a person.
--
--   controller_color  'yellow' | 'cyan' | 'pink' | 'purple', NULL = not chosen
--
-- One colour per game at most (partial unique index). Additive only; apply
-- BEFORE deploying the API release that writes it.

ALTER TABLE game_players
	ADD COLUMN IF NOT EXISTS controller_color TEXT
		CHECK (controller_color IN ('yellow', 'cyan', 'pink', 'purple'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_game_players_controller_color
	ON game_players (game_id, controller_color)
	WHERE controller_color IS NOT NULL;
