# Edit: useForm

`useForm('put', url, data)` with Precognition through `{{bind … validate=true}}`: dirty state, Discard, and errors before you save.

<DemoLink path="/ideas/1/edit" />

## The page

<<< @/../demo/resources/js/pages/Ideas/Edit.gts

Both forms post to the same handlers, `store` and `update`, in `ideas.rs`, which validate the same input:

<<< @/../demo/src/http/handlers/ideas.rs
