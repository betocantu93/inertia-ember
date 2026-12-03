// Glint checks templates against these signatures: page props, `<Form>` fields, links and `{{bind}}`.
import Component from '@glimmer/component';
import { bind, createForm, Deferred, Link, type PageSignature, useForm } from 'inertia-ember';

interface Idea {
  id: number;
  title: string;
}

const IdeaForm = createForm<{ title: string }>();

export default class Show extends Component<PageSignature<{ idea: Idea; comments?: string[] }>> {
  form = useForm({ title: this.args.props.idea.title });

  <template>
    <h1>{{@props.idea.title}}</h1>
    <p>{{@props.auth.user.name}}</p>
    <Link @href='/ideas' @prefetch='hover' @preserveScroll={{true}}>Back</Link>
    <input {{bind this.form 'title'}} />

    <IdeaForm @action='/ideas' @method='post' @resetOnSuccess={{array 'title'}} as |f|>
      {{f.errors.title}}
      <button disabled={{f.processing}}>Save</button>
    </IdeaForm>

    <Deferred @data='comments'>
      <:default as |state|>{{state.reloading}} {{#each @props.comments as |comment|}}{{comment}}{{/each}}</:default>
      <:fallback>Loading…</:fallback>
    </Deferred>

    {{! @glint-expect-error not a prop of this page }}
    {{@props.ideas}}
    {{! @glint-expect-error not a field of the form }}
    <IdeaForm as |f|>{{f.errors.body}}</IdeaForm>
  </template>
}

import { array } from '@ember/helper';
