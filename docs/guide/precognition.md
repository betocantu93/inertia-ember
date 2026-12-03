# Precognition

Precognition validates a form against the server's own rules before it's sent, so you don't repeat them in the browser.
The server needs Precognition support on that route: it validates the request and answers without saving anything.

## With useForm

Pass a method and URL first:

```gts
form = useForm('put', `/posts/${this.args.props.post.id}`, { title: '' }).setValidationTimeout(300);

<template>
  <input {{bind this.form 'title' validate=true}} />
  {{! validates on change; validate='blur' for another event }}
  {{#if this.form.validating}}Checking…{{/if}}
  {{#if (this.form.valid 'title')}}✓{{/if}}
  {{#if this.form.errors.title}}<p>{{this.form.errors.title}}</p>{{/if}}
</template>
```

`form.validate('title')` checks one field and `form.validate()` the touched ones. With
`{{on "change" (fn form.validate "title")}}` the event argument is ignored. Only fields that were touched show errors.

There are also `touch`, `touched`, `valid`, `invalid`, `validating`, `validator()`, `validateFiles`,
`withoutFileValidation`, `withAllErrors`, `setErrors` and `forgetError`. `form.submit()` sends to the same method and
URL. A validation still waiting out its debounce is dropped when the form is sent.

The demo's Edit page works this way. See its [source](/examples/edit), or <DemoLink path="/ideas/1/edit">try it</DemoLink>.

## With `<Form>`

`<Form>` validates against its own `@action`:

```gts
<Form @action='/posts' @method='post' as |form|>
  <input name='email' {{on 'change' (fn form.validate 'email')}} />
  {{#if (form.valid 'email')}}✓{{/if}}
</Form>
```

## On the server

In the demo, a failed validation answers 422 before the handler runs. When it passes, the handler sees the
`Precognition` header and answers 204 instead of saving. A small middleware on those routes keeps only the errors of
the fields the browser asked about:

<<< @/../demo/src/http/middleware/precognition.rs
