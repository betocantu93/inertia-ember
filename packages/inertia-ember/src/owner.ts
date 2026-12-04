// Ensures `@glimmer/global-context` (including `scheduleDestroy`) is initialized even when `createOwner`
// is used in isolation without importing `createInertiaApp` or `renderToString`.
import '@ember/renderer';
import { associateDestroyableChild, destroy, isDestroyed, isDestroying, registerDestructor } from '@ember/destroyable';
import {
  type Factory,
  type FactoryManager,
  type FullName,
  getOwner,
  type RegisterOptions,
  setOwner,
} from '@ember/owner';
import type Owner from '@ember/owner';

export type Modules = Record<string, unknown>;

export type ServiceEntry = Factory<object> | (new (...args: never[]) => object) | object;

export interface CreateOwnerOptions {
  /** Module map from `import.meta.glob('./services/**\/*.ts', { eager: true })`. */
  modules?: Modules;
  /**
   * Services by name: `{ cart: CartService, 'auth/jwt': JwtService, config: existingInstance }`.
   * Classes and Ember factories are instantiated lazily as singletons; plain objects are registered as instances.
   */
  services?: Record<string, ServiceEntry>;
}

export interface InertiaOwner extends Owner {
  readonly isDestroying: boolean;
  readonly isDestroyed: boolean;
  destroy(): void;
  ownerInjection(): object;
  resolveRegistration(fullName: FullName): Factory<object> | object | undefined;
  hasRegistration(fullName: FullName): boolean;
  unregister(fullName: FullName): void;
  registerOptions(fullName: FullName, options: RegisterOptions): void;
  registeredOption<K extends keyof RegisterOptions>(fullName: FullName, optionName: K): RegisterOptions[K] | undefined;
  registeredOptions(fullName: FullName): RegisterOptions | undefined;
  registerOptionsForType(type: string, options: RegisterOptions): void;
  registeredOptionsForType(type: string): RegisterOptions | undefined;
}

const FILE_EXTENSION = /\.\w{1,4}$/;
const LEADING_RELATIVE = /^(?:\.\.?\/)+/;
const CAMEL_BOUNDARY = /([a-z\d])([A-Z])/g;
const SPACES_AND_UNDERSCORES = /[ _]/g;

function dasherize(value: string): string {
  return value.replace(CAMEL_BOUNDARY, '$1_$2').toLowerCase().replace(SPACES_AND_UNDERSCORES, '-');
}

function normalizeModulePath(path: string): string {
  return path.replace(FILE_EXTENSION, '').replace(LEADING_RELATIVE, '');
}

function normalizeFullName(fullName: string): FullName {
  const colon = fullName.indexOf(':');
  if (colon === -1) {
    return fullName as FullName;
  }

  const type = fullName.slice(0, colon);
  const rawName = fullName.slice(colon + 1);
  const name =
    type === 'component' ||
    type === 'helper' ||
    type === 'modifier' ||
    (type === 'template' && rawName.startsWith('components/'))
      ? rawName.replace(/_/g, '-')
      : dasherize(rawName.replace(/\./g, '/'));

  return `${type}:${name}` as FullName;
}

function extractDefault(module: unknown): unknown {
  return module !== null && typeof module === 'object' && 'default' in module
    ? (module as { default: unknown }).default
    : module;
}

function isFactory(value: unknown): value is Factory<object> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as Factory<object>).create === 'function'
  );
}

class LightweightOwner implements InertiaOwner {
  #modules = new Map<string, unknown>();
  #registrations = new Map<string, unknown>();
  #options = new Map<string, RegisterOptions>();
  #typeOptions = new Map<string, RegisterOptions>();
  #cache = new Map<string, unknown>();

  constructor(modules: Modules) {
    for (const path in modules) {
      if (Object.hasOwn(modules, path)) {
        this.#modules.set(normalizeModulePath(path), modules[path]);
      }
    }

    registerDestructor(this, () => {
      this.#cache.clear();
    });
  }

  get isDestroying(): boolean {
    return isDestroying(this);
  }

  get isDestroyed(): boolean {
    return isDestroyed(this);
  }

  destroy(): void {
    destroy(this);
  }

  ownerInjection(): object {
    const injection = {};
    setOwner(injection, this);
    return injection;
  }

  register(fullName: FullName, factory: Factory<object> | object, options?: RegisterOptions): void {
    const normalized = normalizeFullName(fullName);
    this.#registrations.set(normalized, factory);
    this.#cache.delete(normalized);

    if (options) {
      this.#options.set(normalized, { ...this.#options.get(normalized), ...options });
    }
  }

  unregister(fullName: FullName): void {
    const normalized = normalizeFullName(fullName);
    this.#registrations.delete(normalized);
    this.#options.delete(normalized);
    this.#cache.delete(normalized);
  }

  hasRegistration(fullName: FullName): boolean {
    return this.#resolve(normalizeFullName(fullName)) !== undefined;
  }

  resolveRegistration(fullName: FullName): Factory<object> | object | undefined {
    return this.#resolve(normalizeFullName(fullName)) as Factory<object> | object | undefined;
  }

  registerOptions(fullName: FullName, options: RegisterOptions): void {
    const normalized = normalizeFullName(fullName);
    this.#options.set(normalized, { ...this.#options.get(normalized), ...options });
  }

  registeredOption<K extends keyof RegisterOptions>(fullName: FullName, optionName: K): RegisterOptions[K] | undefined {
    return this.#effectiveOption(normalizeFullName(fullName), optionName);
  }

  registeredOptions(fullName: FullName): RegisterOptions | undefined {
    return this.#options.get(normalizeFullName(fullName));
  }

  registerOptionsForType(type: string, options: RegisterOptions): void {
    this.#typeOptions.set(type, { ...this.#typeOptions.get(type), ...options });
  }

  registeredOptionsForType(type: string): RegisterOptions | undefined {
    return this.#typeOptions.get(type);
  }

  lookup<Type extends string, Name extends string>(
    fullName: FullName<Type, Name>,
    options?: RegisterOptions,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): any {
    if (isDestroyed(this)) {
      return undefined;
    }

    const normalized = normalizeFullName(fullName);
    const singleton = options?.singleton ?? this.#effectiveOption(normalized, 'singleton') ?? true;

    if (singleton && this.#cache.has(normalized)) {
      return this.#cache.get(normalized);
    }

    const factory = this.#resolve(normalized);
    if (factory === undefined) {
      return undefined;
    }

    const instantiate = options?.instantiate ?? this.#effectiveOption(normalized, 'instantiate') ?? true;
    const instance = instantiate ? this.#instantiate(factory) : factory;

    if (singleton) {
      this.#cache.set(normalized, instance);

      if (
        instantiate &&
        !isDestroying(this) &&
        instance !== null &&
        (typeof instance === 'object' || typeof instance === 'function')
      ) {
        associateDestroyableChild(this, instance);
      }
    }

    return instance;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  factoryFor<Type extends string, Name extends string>(fullName: FullName<Type, Name>): any {
    const normalized = normalizeFullName(fullName);
    const factory = this.#resolve(normalized);

    if (factory === undefined) {
      return undefined;
    }

    return {
      class: factory as Factory<object>,
      create: (initialValues?: Record<string, unknown>) => this.#instantiate(factory, initialValues) as object,
    } satisfies FactoryManager<object>;
  }

  #effectiveOption<K extends keyof RegisterOptions>(normalized: FullName, key: K): RegisterOptions[K] | undefined {
    const perName = this.#options.get(normalized)?.[key];
    if (perName !== undefined) {
      return perName;
    }

    const type = normalized.slice(0, normalized.indexOf(':'));
    return this.#typeOptions.get(type)?.[key];
  }

  #resolve(normalized: FullName): unknown {
    if (this.#registrations.has(normalized)) {
      return this.#registrations.get(normalized);
    }

    const colon = normalized.indexOf(':');
    if (colon === -1) {
      return undefined;
    }

    const type = normalized.slice(0, colon);
    const name = normalized.slice(colon + 1);

    if (name === 'main' && this.#modules.has(type)) {
      return extractDefault(this.#modules.get(type));
    }

    const dir = type === 'config' ? type : `${type}s`;
    const target = `${dir}/${name}`;

    if (this.#modules.has(target)) {
      return extractDefault(this.#modules.get(target));
    }

    if (type === 'component' && this.#modules.has(`${target}/index`)) {
      return extractDefault(this.#modules.get(`${target}/index`));
    }

    return undefined;
  }

  #instantiate(factory: unknown, initialValues?: Record<string, unknown>): unknown {
    let instance: unknown;

    if (isFactory(factory)) {
      const props = initialValues ? Object.assign(this.ownerInjection(), initialValues) : this.ownerInjection();
      instance = factory.create(props);
    } else if (typeof factory === 'function') {
      const Ctor = factory as new (owner: Owner, initialValues?: Record<string, unknown>) => object;
      instance = initialValues !== undefined ? new Ctor(this, initialValues) : new Ctor(this);
    } else {
      return factory;
    }

    if (instance !== null && (typeof instance === 'object' || typeof instance === 'function') && !getOwner(instance)) {
      setOwner(instance, this);
    }

    return instance;
  }
}

function isCreateOwnerOptions(input: Modules | CreateOwnerOptions): input is CreateOwnerOptions {
  let hasOptionKey = false;

  for (const key in input) {
    if (!Object.hasOwn(input, key)) {
      continue;
    }

    if (key !== 'modules' && key !== 'services') {
      return false;
    }

    const value = (input as Record<string, unknown>)[key];
    if (value !== undefined && (typeof value !== 'object' || value === null || 'default' in value)) {
      return false;
    }

    hasOptionKey = true;
  }

  return hasOptionKey;
}

/**
 * An owner for services and `@service` injections in your pages, built either from a Vite module glob or an explicit
 * `services` map:
 *
 *   createInertiaApp({
 *     owner: () => createOwner(import.meta.glob('./services/**\/*.ts', { eager: true })),
 *   });
 *
 *   createInertiaApp({
 *     owner: () => createOwner({ services: { cart: CartService, config: appConfig } }),
 *   });
 *
 * Lightweight by design: it does not boot `@ember/application`, keeping Ember's router and classic container
 * out of your bundle and making per-request SSR owners instant.
 */
export async function createOwner(modulesOrOptions: Modules | CreateOwnerOptions = {}): Promise<InertiaOwner> {
  if (!isCreateOwnerOptions(modulesOrOptions)) {
    return new LightweightOwner(modulesOrOptions);
  }

  const owner = new LightweightOwner(modulesOrOptions.modules ?? {});
  const services = modulesOrOptions.services;

  if (services) {
    for (const name in services) {
      if (!Object.hasOwn(services, name)) {
        continue;
      }

      const entry = extractDefault(services[name]);
      const shouldInstantiate = isFactory(entry) || typeof entry === 'function';
      owner.register(`service:${name}`, entry as Factory<object> | object, { instantiate: shouldInstantiate });
    }
  }

  return owner;
}
