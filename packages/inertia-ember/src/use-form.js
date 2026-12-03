import { tracked } from '@glimmer/tracking';
import { trackedObject } from '@ember/reactive/collections';
import { router, UseFormUtils } from '@inertiajs/core';
import { cloneDeep, isEqual } from 'es-toolkit';
import { get, has, set } from 'es-toolkit/compat';

import { config } from './config.js';

const RESERVED = new Set([
  'errors',
  'hasErrors',
  'isDirty',
  'processing',
  'progress',
  'wasSuccessful',
  'recentlySuccessful',
  'data',
  'set',
  'get',
  'transform',
  'defaults',
  'reset',
  'setError',
  'clearErrors',
  'resetAndClearErrors',
  'submit',
  'post',
  'put',
  'patch',
  'delete',
  'query',
  'cancel',
  'dontRemember',
  'optimistic',
]);

/**
 * Form state for a page: `form = useForm({ title: '', body: '' })`, then `form.title`, `form.errors.title`,
 * `form.processing`, `form.post('/posts')`. Fields are tracked, so templates update as they change.
 * Pass a remember key first, `useForm('CreatePost', { … })`, to keep the input in history across visits.
 */
export class InertiaForm {
  @tracked errors = {};
  @tracked processing = false;
  @tracked progress = null;
  @tracked wasSuccessful = false;
  @tracked recentlySuccessful = false;
  @tracked _defaults;

  #store;
  // Field names, kept out of tracking so data() can run while defaults change.
  #keys = [];
  #rememberKey;
  #resolveData;
  #isDataFunction;
  #transform = (data) => data;
  #cancelToken = null;
  #recentlySuccessfulTimeout = null;
  #defaultsCalledInOnSuccess = false;
  #rememberExcludeKeys = [];
  #pendingOptimistic = null;

  constructor(rememberKey, data) {
    this.#rememberKey = rememberKey;
    this.#isDataFunction = typeof data === 'function';
    this.#resolveData = () => (this.#isDataFunction ? data() : data);

    const restored = rememberKey ? router.restore(rememberKey) : null;
    const initial = restored?.data ?? cloneDeep(this.#resolveData());

    const conflicts = Object.keys(initial).filter((key) => RESERVED.has(key));

    if (conflicts.length > 0) {
      console.error(
        `[inertia-ember] useForm() data has field(s) that clash with form methods: ${conflicts.join(', ')}. Rename them.`,
      );
    }

    this.#keys = Object.keys(initial);
    this.#store = trackedObject(cloneDeep(initial));
    this._defaults = cloneDeep(initial);
    this.errors = restored?.errors ?? {};

    for (const key of Object.keys(initial)) {
      if (RESERVED.has(key)) {
        continue;
      }

      Object.defineProperty(this, key, {
        enumerable: true,
        configurable: true,
        get: () => this.#store[key],
        set: (value) => this.set(key, value),
      });
    }
  }

  get isDirty() {
    return !isEqual(this.data(), this._defaults);
  }

  get hasErrors() {
    return Object.keys(this.errors).length > 0;
  }

  /** The form's fields as a plain object. */
  data() {
    return this.#keys.reduce((carry, key) => {
      carry[key] = cloneDeep(this.#store[key]);
      return carry;
    }, {});
  }

  /** Set a field. Dot paths such as `address.city` reach into nested objects. */
  set(path, value) {
    if (typeof path === 'object') {
      Object.entries(path).forEach(([key, item]) => this.set(key, item));
      return this;
    }

    const [root, ...rest] = String(path).split('.');

    if (!this.#keys.includes(root)) {
      this.#keys.push(root);
    }

    if (rest.length === 0) {
      this.#store[root] = value;
    } else {
      const next = cloneDeep(this.#store[root] ?? {});
      set(next, rest.join('.'), value);
      this.#store[root] = next;
    }

    this.#remember();
    return this;
  }

  transform(callback) {
    this.#transform = callback;
    return this;
  }

  defaults(fieldOrFields, maybeValue) {
    if (this.#isDataFunction) {
      throw new Error('[inertia-ember] You cannot call defaults() when the form data is a function.');
    }

    this.#defaultsCalledInOnSuccess = true;

    if (fieldOrFields === undefined) {
      this._defaults = this.data();
    } else if (typeof fieldOrFields === 'string') {
      this._defaults = set(cloneDeep(this._defaults), fieldOrFields, maybeValue);
    } else {
      this._defaults = Object.assign(cloneDeep(this._defaults), fieldOrFields);
    }

    for (const key of Object.keys(this._defaults)) {
      if (!this.#keys.includes(key)) {
        this.#keys.push(key);
      }
    }

    return this;
  }

  reset(...fields) {
    const source = cloneDeep(this.#isDataFunction ? this.#resolveData() : this._defaults);

    if (fields.length === 0) {
      if (this.#isDataFunction) {
        this._defaults = cloneDeep(source);
      }

      Object.keys(source).forEach((key) => (this.#store[key] = source[key]));
    } else {
      fields
        .filter((field) => has(source, field))
        .forEach((field) => {
          if (this.#isDataFunction) {
            this._defaults = set(cloneDeep(this._defaults), field, get(source, field));
          }

          this.set(field, get(source, field));
        });
    }

    this.#remember();
    return this;
  }

  setError(fieldOrFields, maybeValue) {
    const errors = typeof fieldOrFields === 'string' ? { [fieldOrFields]: maybeValue } : fieldOrFields;
    this.errors = { ...this.errors, ...errors };
    this.#remember();
    return this;
  }

  clearErrors(...fields) {
    this.errors =
      fields.length === 0
        ? {}
        : Object.fromEntries(Object.entries(this.errors).filter(([field]) => !fields.includes(field)));
    this.#remember();
    return this;
  }

  resetAndClearErrors(...fields) {
    this.reset(...fields);
    this.clearErrors(...fields);
    return this;
  }

  dontRemember(...keys) {
    this.#rememberExcludeKeys = keys;
    return this;
  }

  /** Apply `callback(pageProps)` to the page right away and roll it back if the request fails. */
  optimistic(callback) {
    this.#pendingOptimistic = callback;
    return this;
  }

  submit(...args) {
    const { method, url, options } = UseFormUtils.parseSubmitArguments(args, null);
    this.#defaultsCalledInOnSuccess = false;

    const data = this.#transform(this.data());
    const visit = {
      ...options,
      onCancelToken: (token) => {
        this.#cancelToken = token;
        return options.onCancelToken?.(token);
      },
      onBefore: (event) => {
        this.wasSuccessful = false;
        this.recentlySuccessful = false;
        clearTimeout(this.#recentlySuccessfulTimeout);
        return options.onBefore?.(event);
      },
      onStart: (event) => {
        this.processing = true;
        return options.onStart?.(event);
      },
      onProgress: (event) => {
        this.progress = event || null;
        return options.onProgress?.(event);
      },
      onSuccess: async (page) => {
        this.clearErrors();
        this.wasSuccessful = true;
        this.recentlySuccessful = true;
        this.#recentlySuccessfulTimeout = setTimeout(
          () => (this.recentlySuccessful = false),
          config.get('form.recentlySuccessfulDuration'),
        );

        const result = options.onSuccess ? await options.onSuccess(page) : null;

        if (!this.#defaultsCalledInOnSuccess) {
          this._defaults = this.data();
        }

        return result;
      },
      onError: (errors) => {
        this.clearErrors().setError(errors);
        return options.onError?.(errors);
      },
      onCancel: () => options.onCancel?.(),
      onFinish: (event) => {
        this.processing = false;
        this.progress = null;
        this.#cancelToken = null;
        return options.onFinish?.(event);
      },
      optimistic: options.optimistic ?? this.#pendingOptimistic ?? undefined,
    };

    this.#pendingOptimistic = null;

    if (method === 'delete') {
      router.delete(url, { ...visit, data });
    } else {
      router[method](url, data, visit);
    }
  }

  get = (url, options = {}) => this.submit('get', url, options);
  post = (url, options = {}) => this.submit('post', url, options);
  put = (url, options = {}) => this.submit('put', url, options);
  patch = (url, options = {}) => this.submit('patch', url, options);
  delete = (url, options = {}) => this.submit('delete', url, options);
  query = (url, options = {}) => this.submit('query', url, options);

  cancel = () => {
    this.#cancelToken?.cancel();
  };

  #remember() {
    if (!this.#rememberKey) {
      return;
    }

    const data = this.data();
    this.#rememberExcludeKeys.forEach((key) => delete data[key]);
    const value = { data, errors: { ...this.errors } };

    if (!isEqual(router.restore(this.#rememberKey), value)) {
      router.remember(value, this.#rememberKey);
    }
  }
}

export default function useForm(...args) {
  const { rememberKey, data } = UseFormUtils.parseUseFormArguments(...args);
  return new InertiaForm(rememberKey, data);
}
