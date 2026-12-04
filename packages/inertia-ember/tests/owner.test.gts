import { registerDestructor } from '@ember/destroyable';
import { getOwner } from '@ember/owner';
import { run } from '@ember/runloop';
import Service, { service } from '@ember/service';
import Component from '@glimmer/component';
import { describe, expect, it, vi } from 'vitest';

import { createOwner } from '../src/owner.ts';
import { renderToString } from '../src/server.ts';

describe('createOwner', () => {
  it('resolves @service injections with dasherized, nested, and relative paths', async () => {
    class CartService extends Service {
      items = 3;
    }

    class MyCartService extends Service {
      label = 'camel-to-dash';
    }

    class NestedAuthService extends Service {
      user = 'ada';
    }

    class ThemeService extends Service {
      mode = 'dark';
    }

    class LocaleService extends Service {
      code = 'es-MX';
    }

    class Summary extends Component {
      @service declare cart: CartService;
      @service declare myCart: MyCartService;
      @service('nested/auth') declare auth: NestedAuthService;
      @service declare theme: ThemeService;
      @service declare locale: LocaleService;

      <template>
        <p>{{this.cart.items}}|{{this.myCart.label}}|{{this.auth.user}}|{{this.theme.mode}}|{{this.locale.code}}</p>
      </template>
    }

    const owner = await createOwner({
      './services/cart.ts': { default: CartService },
      './services/my-cart.ts': { default: MyCartService },
      './services/nested/auth.ts': { default: NestedAuthService },
      '../services/theme.ts': { default: ThemeService },
      '../../services/locale.ts': { default: LocaleService },
    });

    const { body } = renderToString(Summary, { owner });
    expect(body.replace(/<!--[\s\S]*?-->/g, '')).toContain('<p>3|camel-to-dash|ada|dark|es-MX</p>');

    run(() => owner.destroy());
  });

  it('supports service-to-service @service injection and attaches getOwner()', async () => {
    class ConfigService extends Service {
      currency = 'USD';
    }

    class PricingService extends Service {
      @service declare config: ConfigService;

      format(amount: number) {
        return `${this.config.currency} ${amount}`;
      }
    }

    const owner = await createOwner({
      './services/config.ts': { default: ConfigService },
      './services/pricing.ts': { default: PricingService },
    });

    const pricing = owner.lookup('service:pricing') as PricingService;
    const config = owner.lookup('service:config') as ConfigService;

    expect(pricing.format(42)).toBe('USD 42');
    expect(getOwner(pricing)).toBe(owner);
    expect(getOwner(config)).toBe(owner);

    run(() => owner.destroy());
  });

  it('caches singletons by default and respects singleton: false and instantiate: false', async () => {
    let created = 0;

    class CounterService extends Service {
      id = ++created;
    }

    const rawConfig = { apiUrl: 'https://example.test' };

    const owner = await createOwner({
      './services/counter.ts': { default: CounterService },
    });

    const first = owner.lookup('service:counter') as CounterService;
    const second = owner.lookup('service:counter') as CounterService;
    expect(first).toBe(second);
    expect(first.id).toBe(1);

    const ephemeralA = owner.lookup('service:counter', { singleton: false }) as CounterService;
    const ephemeralB = owner.lookup('service:counter', { singleton: false }) as CounterService;
    expect(ephemeralA).not.toBe(ephemeralB);
    expect(ephemeralA).not.toBe(first);

    owner.register('config:environment', rawConfig, { instantiate: false });
    expect(owner.lookup('config:environment')).toBe(rawConfig);

    owner.registerOptionsForType('widget', { singleton: false });
    owner.register('widget:button', CounterService);
    const widgetA = owner.lookup('widget:button') as CounterService;
    const widgetB = owner.lookup('widget:button') as CounterService;
    expect(widgetA).not.toBe(widgetB);
    expect(owner.registeredOption('widget:button', 'singleton')).toBe(false);
    expect(owner.registeredOptionsForType('widget')).toEqual({ singleton: false });

    run(() => owner.destroy());
  });

  it('supports register, unregister, hasRegistration, resolveRegistration, and factoryFor', async () => {
    class Greeter extends Service {
      declare name: string;
    }

    const owner = await createOwner();
    expect(owner.hasRegistration('service:greeter')).toBe(false);
    expect(owner.lookup('service:greeter')).toBeUndefined();
    expect(owner.factoryFor('service:greeter')).toBeUndefined();

    owner.register('service:greeter', Greeter);
    expect(owner.hasRegistration('service:greeter')).toBe(true);
    expect(owner.resolveRegistration('service:greeter')).toBe(Greeter);

    const factory = owner.factoryFor('service:greeter');
    expect(factory?.class).toBe(Greeter);

    const instance = factory?.create({ name: 'Ada' }) as Greeter;
    expect(instance).toBeInstanceOf(Greeter);
    expect(instance.name).toBe('Ada');
    expect(getOwner(instance)).toBe(owner);

    owner.registerOptions('service:greeter', { singleton: false });
    expect(owner.registeredOptions('service:greeter')).toEqual({ singleton: false });

    owner.unregister('service:greeter');
    expect(owner.hasRegistration('service:greeter')).toBe(false);
    expect(owner.lookup('service:greeter')).toBeUndefined();

    run(() => owner.destroy());
  });

  it('instantiates plain ES class services with owner attached', async () => {
    class DepService extends Service {
      value = 'from-dep';
    }

    class PlainService {
      @service declare dep: DepService;
      readonly receivedOwner: unknown;

      constructor(owner: unknown) {
        this.receivedOwner = owner;
      }
    }

    const owner = await createOwner({
      './services/dep.ts': { default: DepService },
      './services/plain.ts': { default: PlainService },
    });

    const plain = owner.lookup('service:plain') as PlainService;
    expect(plain.receivedOwner).toBe(owner);
    expect(getOwner(plain)).toBe(owner);
    expect(plain.dep.value).toBe('from-dep');

    run(() => owner.destroy());
  });

  it('destroys singleton services and runs destructors on owner.destroy()', async () => {
    const events: string[] = [];

    class ManagedService extends Service {
      willDestroy() {
        super.willDestroy();
        events.push('service:willDestroy');
      }
    }

    const staticObject = {};
    const staticDestructor = vi.fn();
    registerDestructor(staticObject, staticDestructor);

    const owner = await createOwner({
      './services/managed.ts': { default: ManagedService },
    });

    owner.register('config:static', staticObject, { instantiate: false });
    owner.lookup('config:static');

    const managed = owner.lookup('service:managed') as ManagedService;
    registerDestructor(managed, () => events.push('service:destructor'));
    registerDestructor(owner, () => events.push('owner:destructor'));

    // Non-singleton instances created via factoryFor() are caller-owned, not retained by the owner.
    const manual = owner.factoryFor('service:managed')?.create() as ManagedService;
    const manualDestructor = vi.fn();
    registerDestructor(manual, manualDestructor);

    expect(owner.isDestroying).toBe(false);
    expect(owner.isDestroyed).toBe(false);

    run(() => {
      owner.destroy();
      expect(owner.isDestroying).toBe(true);
    });

    expect(owner.isDestroyed).toBe(true);
    expect(events).toContain('service:willDestroy');
    expect(events).toContain('service:destructor');
    expect(events).toContain('owner:destructor');
    expect(staticDestructor).not.toHaveBeenCalled();
    expect(manualDestructor).not.toHaveBeenCalled();
    expect(owner.lookup('service:managed')).toBeUndefined();
  });

  it('isolates service instances across separate owners', async () => {
    class RequestStateService extends Service {
      token = '';
    }

    const modules = {
      './services/request-state.ts': { default: RequestStateService },
    };

    const ownerA = await createOwner(modules);
    const ownerB = await createOwner(modules);

    const stateA = ownerA.lookup('service:request-state') as RequestStateService;
    const stateB = ownerB.lookup('service:request-state') as RequestStateService;

    stateA.token = 'alice';
    stateB.token = 'bob';

    expect(stateA).not.toBe(stateB);
    expect((ownerA.lookup('service:request-state') as RequestStateService).token).toBe('alice');
    expect((ownerB.lookup('service:request-state') as RequestStateService).token).toBe('bob');

    run(() => ownerA.destroy());
    expect(ownerA.isDestroyed).toBe(true);
    expect(ownerB.isDestroyed).toBe(false);
    expect((ownerB.lookup('service:request-state') as RequestStateService).token).toBe('bob');

    run(() => ownerB.destroy());
  });

  it('accepts { services } with Service subclasses, plain classes, and pre-built instances', async () => {
    const destroyed: string[] = [];

    class CartService extends Service {
      items = 5;
      willDestroy() {
        super.willDestroy();
        destroyed.push('cart');
      }
    }

    class ClockService {
      label = 'utc';
      constructor() {
        registerDestructor(this, () => destroyed.push('clock'));
      }
    }

    class NestedAuthService extends Service {
      user = 'grace';
    }

    const appConfig = { apiBase: '/api/v1' };
    const configDestructor = vi.fn();
    registerDestructor(appConfig, configDestructor);

    class Dashboard extends Component {
      @service declare myCart: CartService;
      @service declare clock: ClockService;
      @service('auth/jwt') declare auth: NestedAuthService;
      @service declare config: typeof appConfig;

      <template>
        <p>{{this.myCart.items}}|{{this.clock.label}}|{{this.auth.user}}|{{this.config.apiBase}}</p>
      </template>
    }

    const owner = await createOwner({
      services: {
        myCart: CartService,
        clock: ClockService,
        'auth/jwt': NestedAuthService,
        config: appConfig,
      },
    });

    const { body } = renderToString(Dashboard, { owner });
    expect(body.replace(/<!--[\s\S]*?-->/g, '')).toContain('<p>5|utc|grace|/api/v1</p>');
    expect(owner.lookup('service:config')).toBe(appConfig);
    expect(getOwner(owner.lookup('service:my-cart') as object)).toBe(owner);

    run(() => owner.destroy());
    expect(destroyed).toContain('cart');
    expect(destroyed).toContain('clock');
    expect(configDestructor).not.toHaveBeenCalled();
  });

  it('lets { modules, services } override individual glob-discovered services', async () => {
    class RealAuth extends Service {
      user = 'real';
    }

    class RealTheme extends Service {
      mode = 'light';
    }

    const fakeAuth = { user: 'mocked' };

    const owner = await createOwner({
      modules: {
        './services/auth.ts': { default: RealAuth },
        './services/theme.ts': { default: RealTheme },
      },
      services: {
        auth: fakeAuth,
      },
    });

    expect(owner.lookup('service:auth')).toBe(fakeAuth);
    expect((owner.lookup('service:theme') as RealTheme).mode).toBe('light');

    run(() => owner.destroy());
  });
});
