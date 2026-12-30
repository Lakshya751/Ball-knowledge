-- Add the "header" rarity tier (between tap-in and worldie/"Screamer").
-- Scoring is now five tiers with fixed points: 10 / 40 / 65 / 85 / 100.
alter type rarity_tier add value if not exists 'header' before 'worldie';
