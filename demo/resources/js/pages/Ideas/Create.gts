import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { createForm, Link, type PageSignature, useHttp } from 'inertia-ember';

import { buttonClass, FieldError, inputClass, PageHeader, ValidMark } from '../../components/ui.gts';
import type { Idea, IdeaInput } from '../../types.ts';

// The same <Form>, typed by its fields: `form.errors.title` and `form.valid 'title'` are checked by Glint.
const IdeaForm = createForm<IdeaInput>();

export default class IdeasCreate extends Component<PageSignature<{ categories: string[] }>> {
  // A JSON lookup, not a visit: the page stays put while the title is typed.
  similar = useHttp<{ title: string }, Idea[]>({ title: '' });
  timer: ReturnType<typeof setTimeout> | undefined;

  lookUp = (event: Event): void => {
    clearTimeout(this.timer);
    this.similar.title = (event.target as HTMLInputElement).value;
    this.timer = setTimeout(() => this.similar.get('/api/ideas/similar').catch(() => {}), 300);
  };

  willDestroy(): void {
    super.willDestroy();
    clearTimeout(this.timer);
    this.similar.cancel();
  }

  <template>
    <PageHeader
      @eyebrow='&lt;Form&gt; · Precognition · useHttp'
      @title='New idea'
      @lead="A plain HTML form: fields are read by their name, no state to wire up. Each field is checked against the server's rules when you leave it, before anything is saved."
    />

    <IdeaForm
      @action='/ideas'
      @method='post'
      @disableWhileProcessing={{true}}
      @validationTimeout={{300}}
      class='max-w-2xl space-y-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200 sm:p-6'
      data-test-form
      as |form|
    >
      <div>
        <div class='mb-1 flex items-center justify-between gap-2'>
          <label class='block text-sm font-medium' for='title'>Title</label>
          <ValidMark @field='title' @valid={{form.valid 'title'}} />
        </div>
        <input
          id='title'
          name='title'
          class={{inputClass}}
          placeholder='A short pitch'
          autocomplete='off'
          {{on 'input' this.lookUp}}
          {{on 'change' (fn form.validate 'title')}}
        />
        <FieldError @field='title' @message={{form.errors.title}} />

        {{#if this.similar.response.length}}
          <div class='mt-2 rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-200' data-test-similar-titles>
            <p class='mb-1 font-medium text-amber-900'>Already proposed? Vote for one of these instead:</p>
            <ul class='space-y-1'>
              {{#each this.similar.response key='id' as |idea|}}
                <li class='flex gap-2'>
                  <span class='font-mono text-xs text-amber-800 tabular-nums'>▲{{idea.votes}}</span>
                  <Link
                    @href='/ideas/{{idea.id}}'
                    class='truncate text-amber-950 underline-offset-2 first-letter:uppercase hover:underline'
                  >
                    {{idea.title}}
                  </Link>
                </li>
              {{/each}}
            </ul>
          </div>
        {{/if}}
      </div>

      <div>
        <div class='mb-1 flex items-center justify-between gap-2'>
          <label class='block text-sm font-medium' for='category'>Category</label>
          <ValidMark @field='category' @valid={{form.valid 'category'}} />
        </div>
        <select id='category' name='category' class={{inputClass}} {{on 'change' (fn form.validate 'category')}}>
          <option value=''>Pick one…</option>
          {{#each @props.categories as |category|}}
            <option value={{category}}>{{category}}</option>
          {{/each}}
        </select>
        <FieldError @field='category' @message={{form.errors.category}} />
      </div>

      <div>
        <div class='mb-1 flex items-center justify-between gap-2'>
          <label class='block text-sm font-medium' for='body'>Description</label>
          <ValidMark @field='body' @valid={{form.valid 'body'}} />
        </div>
        <textarea
          id='body'
          name='body'
          rows='6'
          class={{inputClass}}
          placeholder='What should we build, and why?'
          {{on 'change' (fn form.validate 'body')}}
        ></textarea>
        <FieldError @field='body' @message={{form.errors.body}} />
      </div>

      <div class='flex flex-wrap items-center gap-3'>
        <button type='submit' class={{buttonClass}} disabled={{form.processing}} data-test-submit>
          {{if form.processing 'Publishing…' 'Publish idea'}}
        </button>
        <Link @href='/ideas' class='text-sm text-stone-600 hover:text-stone-900'>Cancel</Link>
        {{#if form.validating}}
          <span class='text-xs text-stone-500' data-test-validating>Checking…</span>
        {{/if}}
        {{#if form.isDirty}}
          <span class='ml-auto text-xs text-amber-700' data-test-dirty>Unsaved changes</span>
        {{/if}}
        {{#if form.hasErrors}}
          <span class='ml-auto text-xs text-red-600'>Fix the highlighted fields.</span>
        {{/if}}
      </div>
    </IdeaForm>
  </template>
}
