import { Form, Link } from 'inertia-ember';

import { buttonClass, FieldError, inputClass, PageHeader } from '../../components/ui.gjs';

<template>
  <PageHeader
    @eyebrow='&lt;Form&gt;'
    @title='New idea'
    @lead="A plain HTML form: fields are read by their name, no state to wire up. Submit it empty to see the server's validation errors."
  />

  <Form
    @action='/ideas'
    @method='post'
    @disableWhileProcessing={{true}}
    class='max-w-2xl space-y-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200 sm:p-6'
    data-test-form
    as |form|
  >
    <div>
      <label class='mb-1 block text-sm font-medium' for='title'>Title</label>
      <input id='title' name='title' class={{inputClass}} placeholder='A short pitch' />
      <FieldError @field='title' @message={{form.errors.title}} />
    </div>

    <div>
      <label class='mb-1 block text-sm font-medium' for='category'>Category</label>
      <select id='category' name='category' class={{inputClass}}>
        <option value=''>Pick one…</option>
        {{#each @props.categories as |category|}}
          <option value={{category}}>{{category}}</option>
        {{/each}}
      </select>
      <FieldError @field='category' @message={{form.errors.category}} />
    </div>

    <div>
      <label class='mb-1 block text-sm font-medium' for='body'>Description</label>
      <textarea
        id='body'
        name='body'
        rows='6'
        class={{inputClass}}
        placeholder='What should we build, and why?'
      ></textarea>
      <FieldError @field='body' @message={{form.errors.body}} />
    </div>

    <div class='flex flex-wrap items-center gap-3'>
      <button type='submit' class={{buttonClass}} disabled={{form.processing}} data-test-submit>
        {{if form.processing 'Publishing…' 'Publish idea'}}
      </button>
      <Link @href='/ideas' class='text-sm text-stone-600 hover:text-stone-900'>Cancel</Link>
      {{#if form.isDirty}}
        <span class='ml-auto text-xs text-amber-700' data-test-dirty>Unsaved changes</span>
      {{/if}}
      {{#if form.hasErrors}}
        <span class='ml-auto text-xs text-red-600'>Fix the highlighted fields.</span>
      {{/if}}
    </div>
  </Form>
</template>
