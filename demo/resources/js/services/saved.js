import { tracked } from '@glimmer/tracking';
import Service from '@ember/service';

/**
 * Ideas the visitor saved for later. A service lives as long as the owner, so the list survives every
 * Inertia visit without going to the server; a reload starts it over.
 */
export default class SavedService extends Service {
  @tracked ideas = [];

  has = (id) => this.ideas.some((idea) => idea.id === id);

  toggle = (idea) => {
    this.ideas = this.has(idea.id)
      ? this.ideas.filter((saved) => saved.id !== idea.id)
      : [...this.ideas, { id: idea.id, title: idea.title }];
  };
}
