import Application from '@ember/application';
import type ApplicationInstance from '@ember/application/instance';

export type Modules = Record<string, unknown>;

/**
 * An owner for services and `@service` injections in your pages, built from a map of modules the way Ember's
 * strict resolver reads them:
 *
 *   createInertiaApp({
 *     owner: () => createOwner(import.meta.glob('./services/*.ts', { eager: true })),
 *   });
 *
 * Keys are paths from the folder the glob starts in (`./services/cart.ts` registers `service:cart`).
 * Inertia does the routing, so the owner has no Ember router and starts no event dispatcher.
 */
export async function createOwner(modules: Modules = {}): Promise<ApplicationInstance> {
  const app = Application.create({
    autoboot: false,
    modules: normalizeModules(modules),
    // Nothing renders through the Application itself: `createInertiaApp` renders into its own element.
    rootElement: typeof document === 'undefined' ? undefined : document.createElement('div'),
  });

  await app.boot();

  const instance = app.buildInstance();
  await instance.boot({ isBrowser: typeof window !== 'undefined', shouldRender: false });

  registerDestroy(instance, app);

  return instance;
}

// `import.meta.glob` from `resources/js/app.ts` gives keys such as `./services/cart.ts`; the strict resolver
// wants them relative to the app's root, which is where the glob started.
function normalizeModules(modules: Modules): Modules {
  return Object.fromEntries(Object.entries(modules).map(([path, module]) => [path.replace(/^\.\.?\//, './'), module]));
}

function registerDestroy(instance: ApplicationInstance, app: Application): void {
  const destroy = instance.destroy.bind(instance);

  instance.destroy = () => {
    const destroyed = destroy();
    app.destroy();
    return destroyed;
  };
}
