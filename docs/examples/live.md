# Live: polling

`usePoll` every 2 seconds on just the `stats` prop, with a pause button. `stats` is also live, so votes arrive at once even while paused. "Simulate" votes go through a POST. `<Head>` puts the vote count in the tab title.

<DemoLink path="/dashboard" />

## The page

<<< @/../demo/resources/js/pages/Dashboard.gts

## The handler

<<< @/../demo/src/http/handlers/dashboard.rs
