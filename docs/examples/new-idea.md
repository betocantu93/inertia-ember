# New idea: `<Form>`

`<Form>` with no state of its own, and Precognition: each field is checked against the server's rules on change, with a ✓ when it passes. As you type a title, `useHttp` looks up similar ones. On success, a redirect with a toast.

<DemoLink path="/ideas/new" />

## The page

<<< @/../demo/resources/js/pages/Ideas/Create.gts

Both forms post to the same handlers, `store` and `update`, in `ideas.rs`, which validate the same input:

<<< @/../demo/src/http/handlers/ideas.rs
