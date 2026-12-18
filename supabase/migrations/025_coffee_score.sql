-- Coffee: a score for the coffee itself, next to the overall rating and the study score.
alter table coffee_shop add column if not exists coffee_score int check (coffee_score between 1 and 10);
