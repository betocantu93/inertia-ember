import { capabilities, setModifierManager } from '@ember/modifier';

/**
 * A dependency-free class modifier, the same shape as ember-modifier's: `install(element, positional, named)`
 * runs on insert, `update(positional, named)` when an argument changes, `teardown()` on removal.
 */
export function defineModifier(Definition) {
  return setModifierManager(
    () => ({
      capabilities: capabilities('3.22'),

      createModifier() {
        return { instance: new Definition() };
      },

      installModifier(state, element, args) {
        state.instance.install(element, [...args.positional], {
          ...args.named,
        });
      },

      updateModifier(state, args) {
        state.instance.update([...args.positional], { ...args.named });
      },

      destroyModifier(state) {
        state.instance.teardown?.();
      },
    }),
    Definition,
  );
}
