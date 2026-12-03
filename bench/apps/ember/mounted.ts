import { capabilities, setModifierManager } from '@ember/modifier';

import { markMounted } from '../shared/mounted.ts';

// A modifier runs once its element is in the DOM (never on the server), like React's effect and Vue's onMounted.
export const mounted = setModifierManager(
  () => ({
    capabilities: capabilities('3.22'),
    createModifier: () => ({}),
    installModifier: () => markMounted(),
    updateModifier: () => {},
    destroyModifier: () => {},
  }),
  {},
);
