import { element as emberElement } from '@ember/helper';
import type { ComponentLike, HelperLike } from '@glint/template';

/** Ember's `element` helper, typed for Glint: `(element "ul")` yields a component that renders a `<ul>`. */
export const element = emberElement as unknown as HelperLike<{
  Args: { Positional: [tagName: string] };
  Return: ComponentLike<{ Element: HTMLElement; Blocks: { default: [] } }>;
}>;
