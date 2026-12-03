# Ideas: infinite scroll

`<InfiniteScroll @as="ul">` over a paginated prop. Category chips are `<Link>`s with `@only` and `@reset`. The search box uses `router.get` with a debounce and keeps focus. `useRemember` keeps the grid or list choice when you come back. Ideas you saved show up on top, from the `saved` service.

<DemoLink path="/ideas" />

## The page

<<< @/../demo/resources/js/pages/Ideas/Index.gts

## The handler

<<< @/../demo/src/http/handlers/ideas.rs
