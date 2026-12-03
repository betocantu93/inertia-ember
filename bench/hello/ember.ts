import { renderComponent } from '@ember/renderer';

import Counter from './Counter.gts';

renderComponent(Counter, { into: document.body });
