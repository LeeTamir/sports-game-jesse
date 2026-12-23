-- One row per device per daily puzzle. Safe to run again: every statement is IF NOT EXISTS.
-- No accounts and no personal data: device is a random id the browser made up, ip is a salted hash
-- kept only to cap how many scores one network can post a day.
CREATE TABLE IF NOT EXISTS scores (
  game    TEXT    NOT NULL,
  date    TEXT    NOT NULL,
  device  TEXT    NOT NULL,
  score   INTEGER NOT NULL,
  ip      TEXT    NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (game, date, device)
);
CREATE INDEX IF NOT EXISTS scores_by_day ON scores (game, date, score);
CREATE INDEX IF NOT EXISTS scores_by_ip ON scores (game, date, ip);
