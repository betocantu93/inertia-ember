import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';

export default class Counter extends Component {
  @tracked count = 0;

  increment = (): void => {
    this.count++;
  };

  <template>
    <button type='button' {{on 'click' this.increment}}>{{this.count}}</button>
  </template>
}
