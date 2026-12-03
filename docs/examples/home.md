# Home: useHttp

The home page counts the ideas and comments, and has a newsletter box built with `useHttp`: it posts JSON to `/api/subscribers`, shows the 422 errors, and never leaves the page.

<DemoLink path="/" />

## The page

<<< @/../demo/resources/js/pages/Welcome.gts

## The handler

<<< @/../demo/src/http/handlers/welcome.rs

The newsletter endpoint is a JSON API route:

<<< @/../demo/src/http/handlers/api.rs
