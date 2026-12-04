import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { Link, type PageSignature } from 'inertia-ember';

import { type Item, type ListProps, reversed, totalVotes, voteAll, voteOne } from '../../shared/types.ts';
import { mounted } from '../mounted.ts';

export default class List extends Component<PageSignature<ListProps>> {
  @tracked items: Item[] = this.args.props.items;

  get total(): number {
    return totalVotes(this.items);
  }

  voteAll = (): void => {
    this.items = voteAll(this.items);
  };

  reverse = (): void => {
    this.items = reversed(this.items);
  };

  vote = (id: number): void => {
    this.items = voteOne(this.items, id);
  };

  <template>
    <main {{mounted}}>
      <h1>{{@props.title}}</h1>
      <p class='summary'>{{this.items.length}} items · {{this.total}} votes</p>
      <div class='actions'>
        <button id='vote-all' type='button' {{on 'click' this.voteAll}}>Vote all</button>
        <button id='reverse' type='button' {{on 'click' this.reverse}}>Reverse</button>
      </div>
      <ul>
        {{#each this.items key='id' as |item|}}
          <li>
            <Link @href='/items/{{item.id}}'>{{item.title}}</Link>
            <span class='category'>{{item.category}}</span>
            <button class='vote' type='button' {{on 'click' (fn this.vote item.id)}}>{{item.votes}}</button>
          </li>
        {{/each}}
      </ul>
    </main>
  </template>
}
