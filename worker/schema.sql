-- Run on every deploy, so every statement is safe to run again.
-- No accounts and no personal data: device is a random id the browser made up, ip is a salted hash
-- kept only to cap how many scores one network can post to a board.

-- One row per device per board (a board is one ranked puzzle: see web/src/daily/board.ts).
CREATE TABLE IF NOT EXISTS entries (
  board   TEXT    NOT NULL,
  device  TEXT    NOT NULL,
  score   INTEGER NOT NULL,
  ip      TEXT    NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (board, device)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS entries_by_ip ON entries (board, ip);

-- The running tally: players per score per board. Reading a board's spread costs one row per
-- distinct score instead of one per player.
CREATE TABLE IF NOT EXISTS tallies (
  board TEXT    NOT NULL,
  score INTEGER NOT NULL,
  n     INTEGER NOT NULL,
  PRIMARY KEY (board, score)
) WITHOUT ROWID;

-- Fires only for rows that actually go in (not ones INSERT OR IGNORE skips), in the same write.
CREATE TRIGGER IF NOT EXISTS entries_tally AFTER INSERT ON entries
BEGIN
  INSERT INTO tallies (board, score, n) VALUES (NEW.board, NEW.score, 1)
  ON CONFLICT (board, score) DO UPDATE SET n = n + 1;
END;

-- The first build's table: one daily of each game a day, sports alternating (odd puzzle numbers
-- were NBA Deep Cut and NFL Roulette). Its scores move into entries once; the trigger tallies them.
CREATE TABLE IF NOT EXISTS scores (
  game    TEXT    NOT NULL,
  date    TEXT    NOT NULL,
  device  TEXT    NOT NULL,
  score   INTEGER NOT NULL,
  ip      TEXT    NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (game, date, device)
);
INSERT OR IGNORE INTO entries (board, device, score, ip, created)
SELECT 'daily/' || date || '/'
       || CASE WHEN ((CAST(julianday(date) - julianday('2026-12-23') AS INTEGER) % 2 = 0) = (game = 'deepcut')) THEN 'nba' ELSE 'nfl' END
       || '/' || game,
       device, score, ip, created
FROM scores;
