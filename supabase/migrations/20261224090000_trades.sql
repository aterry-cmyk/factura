-- A business can do several kinds of work: `settings.trade` now holds its trades joined by commas
-- ("painting,drywall,flooring"). The column allowed 60 characters, which a remodeler who picks six
-- trades goes past; twelve trades need about 110.
alter table settings drop constraint if exists settings_trade_check;
alter table settings add constraint settings_trade_check check (char_length(trade) <= 200);
