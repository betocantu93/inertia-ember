import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { bind, Link, useForm } from 'inertia-ember';

import { buttonClass, FieldError, inputClass, PageHeader, secondaryButtonClass } from '../../components/ui.gjs';

export default class IdeasEdit extends Component {
  // The remember key keeps unsaved edits in history: leave the page and press back, and they're still here.
  form = useForm(`Ideas/Edit:${this.args.props.idea.id}`, {
    title: this.args.props.idea.title,
    category: this.args.props.idea.category,
    body: this.args.props.idea.body,
  });

  save = (event) => {
    event.preventDefault();
    this.form.put(`/ideas/${this.args.props.idea.id}`);
  };

  discard = () => {
    this.form.resetAndClearErrors();
  };

  <template>
    <PageHeader
      @eyebrow="useForm · bind modifier"
      @title="Edit idea"
      @lead="Form state lives in a useForm object; the bind modifier keeps each input and field in sync."
    />

    <form
      class="max-w-2xl space-y-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200 sm:p-6"
      data-test-edit-form
      {{on "submit" this.save}}
    >
      <div>
        <label class="mb-1 block text-sm font-medium" for="title">Title</label>
        <input id="title" class={{inputClass}} {{bind this.form "title"}} />
        <FieldError @field="title" @message={{this.form.errors.title}} />
      </div>

      <div>
        <label class="mb-1 block text-sm font-medium" for="category">Category</label>
        <select id="category" class={{inputClass}} {{bind this.form "category"}}>
          {{#each @props.categories as |category|}}
            <option value={{category}}>{{category}}</option>
          {{/each}}
        </select>
        <FieldError @field="category" @message={{this.form.errors.category}} />
      </div>

      <div>
        <label class="mb-1 block text-sm font-medium" for="body">Description</label>
        <textarea id="body" rows="8" class={{inputClass}} {{bind this.form "body"}}></textarea>
        <FieldError @field="body" @message={{this.form.errors.body}} />
        <p class="mt-1 text-right font-mono text-xs text-stone-500">{{this.form.body.length}} / 2000</p>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <button type="submit" class={{buttonClass}} disabled={{this.form.processing}} data-test-save>
          {{if this.form.processing "Saving…" "Save changes"}}
        </button>
        <button
          type="button"
          class={{secondaryButtonClass}}
          disabled={{if this.form.isDirty false true}}
          {{on "click" this.discard}}
        >Discard</button>
        <Link @href="/ideas/{{@props.idea.id}}" class="text-sm text-stone-600 hover:text-stone-900">Back</Link>
        <span class="ml-auto text-xs {{if this.form.isDirty 'text-amber-700' 'text-stone-400'}}" data-test-dirty>
          {{if this.form.isDirty "Unsaved changes" "No changes"}}
        </span>
      </div>
    </form>
  </template>
}
