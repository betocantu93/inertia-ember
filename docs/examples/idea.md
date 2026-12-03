# Idea: deferred and live

A vote button (`<Link @method="post" @only>`) whose count is a live prop: a vote in another tab shows up here over Reverb. A Save button (`@service saved`), a delete that asks first (`@onBefore`), comments that load when they scroll into view (`<WhenVisible>`), "similar ideas" as a deferred prop, and a `useForm` comment form.

<DemoLink path="/ideas/1" />

## The page

<<< @/../demo/resources/js/pages/Ideas/Show.gts

## The handler

<<< @/../demo/src/http/handlers/ideas.rs#show

The comment form posts here:

<<< @/../demo/src/http/handlers/comments.rs
