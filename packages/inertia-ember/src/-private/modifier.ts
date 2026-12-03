import { capabilities, setModifierManager } from '@ember/modifier';

export type NamedArgs = Record<string, unknown>;

/** The shape `defineModifier` expects: the same as ember-modifier's class modifiers. */
export interface ModifierInstance<E extends Element = Element> {
  install(element: E, positional: unknown[], named: NamedArgs): void;
  update(positional: unknown[], named: NamedArgs): void;
  teardown?(): void;
}

interface State {
  instance: ModifierInstance;
}

interface Args {
  positional: readonly unknown[];
  named: NamedArgs;
}

/**
 * A dependency-free class modifier, the same shape as ember-modifier's: `install(element, positional, named)`
 * runs on insert, `update(positional, named)` when an argument changes, `teardown()` on removal.
 */
export function defineModifier<T extends abstract new () => object>(Definition: T): T {
  return setModifierManager(
    () => ({
      capabilities: capabilities('3.22'),

      createModifier(): State {
        return { instance: new (Definition as unknown as new () => ModifierInstance)() };
      },

      installModifier(state: State, element: Element, args: Args) {
        state.instance.install(element, [...args.positional], { ...args.named });
      },

      updateModifier(state: State, args: Args) {
        state.instance.update([...args.positional], { ...args.named });
      },

      destroyModifier(state: State) {
        state.instance.teardown?.();
      },
    }),
    Definition,
  );
}
