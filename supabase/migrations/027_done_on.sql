-- The Work ring counts what was finished on a day, so ticking has to leave a date.
-- Old ticks stay null: they simply don't count toward any past day.
alter table school_item add column if not exists done_on date;
alter table career_todo add column if not exists done_on date;
