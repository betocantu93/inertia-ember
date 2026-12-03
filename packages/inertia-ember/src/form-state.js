import { tracked } from '@glimmer/tracking';
import { trackedObject } from '@ember/reactive/collections';
import { router, UseFormUtils } from '@inertiajs/core';
import { cloneDeep, isEqual } from 'es-toolkit';
import { get, has, set } from 'es-toolkit/compat';
import { createValidator, resolveName, toSimpleValidationErrors } from 'laravel-precognition';

import { isServerRendering } from './-private/environment.js';
import { config } from './config.js';

// Properties of the form itself; a field with one of these names would hide it.
export const RESERVED = new Set([
  'errors',
  'hasErrors',
  'isDirty',
  'processing',
  'progress',
  'wasSuccessful',
  'recentlySuccessful',
  'response',
  'data',
  'set',
  'get',
  'transform',
  'defaults',
  'reset',
  'setError',
  'setErrors',
  'clearErrors',
  'forgetError',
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
  'withPrecognition',
  'validate',
  'validating',
  'validator',
  'touch',
  'touched',
  'valid',
  'invalid',
  'validateFiles',
  'withoutFileValidation',
  'setValidationTimeout',
  'withAllErrors',
]);

const isEvent = (value) => typeof Event !== 'undefined' && value instanceof Event;

/**
 * What `useForm` and `useHttp` share: tracked fields, errors, dirty state, defaults, history (remember) and
 * Precognition. Subclasses add how the form is sent.
 */
export class FormState {
  @tracked errors = {};
  @tracked processing = false;
  @tracked progress = null;
  @tracked wasSuccessful = false;
  @tracked recentlySuccessful = false;
  @tracked validating = false;
  @tracked _defaults;
  @tracked _touched = [];
  @tracked _valid = [];

  #store;
  // Field names, kept out of tracking so data() can run while defaults change.
  #keys = [];
  #rememberKey;
  #resolveData;
  #isDataFunction;
  #transform = (data) => data;
  #recentlySuccessfulTimeout = null;
  #rememberExcludeKeys = [];
  #validator = null;
  #validationTimeout = 1500;
  #withAllErrors = null;

  _precognitionEndpoint = null;
  _defaultsCalledInOnSuccess = false;
  _pendingOptimistic = null;

  constructor({ rememberKey = null, data = {}, precognitionEndpoint = null } = {}) {
    this.#rememberKey = rememberKey;
    this.#isDataFunction = typeof data === 'function';
    this.#resolveData = () => (this.#isDataFunction ? data() : data);

    const restored = rememberKey && !isServerRendering() ? router.restore(rememberKey) : null;
    const initial = restored?.data ?? cloneDeep(this.#resolveData());
    const conflicts = Object.keys(initial).filter((key) => RESERVED.has(key));

    if (conflicts.length > 0) {
      console.error(
        `[inertia-ember] Form data has field(s) that clash with form methods: ${conflicts.join(', ')}. Rename them.`,
      );
    }

    this.#keys = Object.keys(initial);
    this.#store = trackedObject(cloneDeep(initial));
    this._defaults = cloneDeep(initial);
    this.errors = restored?.errors ?? {};

    for (const key of this.#keys) {
      if (!RESERVED.has(key)) {
        this.#defineField(key);
      }
    }

    if (precognitionEndpoint) {
      this.withPrecognition(precognitionEndpoint);
    }
  }

  #defineField(key) {
    if (Object.prototype.hasOwnProperty.call(this, key)) {
      return;
    }

    Object.defineProperty(this, key, {
      enumerable: true,
      configurable: true,
      get: () => this.#store[key],
      set: (value) => this.set(key, value),
    });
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

  /** Set a field, or several with an object. Dot paths such as `address.city` reach into nested objects. */
  set(path, value) {
    if (typeof path === 'object') {
      Object.entries(path).forEach(([key, item]) => this.set(key, item));
      return this;
    }

    const [root, ...rest] = String(path).split('.');

    if (!this.#keys.includes(root)) {
      this.#keys.push(root);

      if (!RESERVED.has(root)) {
        this.#defineField(root);
      }
    }

    if (rest.length === 0) {
      this.#store[root] = value;
    } else {
      const next = cloneDeep(this.#store[root] ?? {});
      set(next, rest.join('.'), value);
      this.#store[root] = next;
    }

    this._remember();
    return this;
  }

  transform(callback) {
    this.#transform = callback;
    return this;
  }

  /** The data as it will be sent: `data()` through `transform`. */
  _transformed() {
    return this.#transform(this.data());
  }

  defaults(fieldOrFields, maybeValue) {
    if (this.#isDataFunction) {
      throw new Error('[inertia-ember] You cannot call defaults() when the form data is a function.');
    }

    this._defaultsCalledInOnSuccess = true;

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
        this.#store[key] = cloneDeep(this._defaults[key]);
        this.#defineField(key);
      }
    }

    this.#validator?.defaults(this._defaults);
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

    this.#validator?.reset(...fields);
    this._remember();
    return this;
  }

  setError(fieldOrFields, maybeValue) {
    const errors = typeof fieldOrFields === 'string' ? { [fieldOrFields]: maybeValue } : fieldOrFields;
    this.errors = { ...this.errors, ...errors };
    this.#validator?.setErrors(this.errors);
    this._remember();
    return this;
  }

  clearErrors(...fields) {
    this.errors =
      fields.length === 0
        ? {}
        : Object.fromEntries(Object.entries(this.errors).filter(([field]) => !fields.includes(field)));

    if (this.#validator) {
      if (fields.length === 0) {
        this.#validator.setErrors({});
      } else {
        fields.forEach((field) => this.#validator.forgetError(field));
      }
    }

    this._remember();
    return this;
  }

  resetAndClearErrors(...fields) {
    this.reset(...fields);
    this.clearErrors(...fields);
    return this;
  }

  dontRemember(...keys) {
    this.#rememberExcludeKeys = keys;
    this._remember();
    return this;
  }

  /** Apply `callback` right away and roll it back if the request fails. */
  optimistic(callback) {
    this._pendingOptimistic = callback;
    return this;
  }

  // Precognition: validate on the server before the form is sent.

  /**
   * Validate against the server's rules as the user types: `useForm('post', '/users', data)` or
   * `form.withPrecognition('post', '/users')`, then `form.validate('email')`.
   */
  withPrecognition(...args) {
    this._precognitionEndpoint = UseFormUtils.createWayfinderCallback(...args);

    if (!this.#validator) {
      const validator = createValidator((client) => {
        const { method, url } = this._precognitionEndpoint();
        return client[method](url, cloneDeep(this._transformed()));
      }, cloneDeep(this._defaults));

      validator
        .on('validatingChanged', () => (this.validating = validator.validating()))
        .on('validatedChanged', () => (this._valid = validator.valid()))
        .on('touchedChanged', () => (this._touched = validator.touched()))
        .on('errorsChanged', () => {
          const errors = this.#withAllErrorsEnabled()
            ? validator.errors()
            : toSimpleValidationErrors(validator.errors());

          this.errors = { ...errors };
          this._valid = validator.valid();
          this._remember();
        });

      this.#validator = validator;
    }

    return this;
  }

  #requireValidator(method) {
    if (!this.#validator) {
      throw new Error(
        `[inertia-ember] form.${method}() needs Precognition: create the form with useForm(method, url, data) or call withPrecognition() first.`,
      );
    }

    return this.#validator;
  }

  #withAllErrorsEnabled() {
    return this.#withAllErrors ?? config.get('form.withAllErrors');
  }

  validator() {
    return this.#validator;
  }

  /**
   * Validate one field, or the touched ones without an argument. Takes a field name, an input event, or
   * a config such as `{ only: ['email'], onSuccess, onValidationError }`.
   */
  validate = (field, validationConfig) => {
    const validator = this.#requireValidator('validate');

    // `{{on "change" (fn form.validate "email")}}` passes the event as the second argument.
    if (isEvent(validationConfig)) {
      validationConfig = undefined;
    }

    if (field && typeof field === 'object' && !('target' in field)) {
      validationConfig = field;
      field = undefined;
    }

    if (field === undefined) {
      validator.validate(validationConfig);
    } else {
      const name = resolveName(field);
      validator.validate(name, get(this._transformed(), name), validationConfig);
    }

    return this;
  };

  touch = (field, ...fields) => {
    const validator = this.#validator;

    if (Array.isArray(field)) {
      validator?.touch(field);
    } else if (typeof field === 'string') {
      validator?.touch([field, ...fields]);
    } else if (field) {
      validator?.touch(field);
    }

    return this;
  };

  touched = (field) => (typeof field === 'string' ? this._touched.includes(field) : this._touched.length > 0);

  valid = (field) => this._valid.includes(field);

  invalid = (field) => field in this.errors;

  validateFiles() {
    this.#validator?.validateFiles();
    return this;
  }

  withoutFileValidation() {
    this.#validator?.withoutFileValidation();
    return this;
  }

  setValidationTimeout(duration) {
    this.#validationTimeout = duration;
    this.#requireValidator('setValidationTimeout').setTimeout(duration);
    return this;
  }

  // Drop a validation that is still waiting out its debounce, so it can't reach the server after the form was
  // sent or left. The validator has no cancel(); setting the timeout rebuilds the debounce, which cancels it.
  _cancelPendingValidation() {
    this.#validator?.setTimeout(this.#validationTimeout);
  }

  /** Keep every message per field (`errors.email` becomes a list) instead of the first one. */
  withAllErrors() {
    this.#withAllErrors = true;
    return this;
  }

  _usesAllErrors() {
    return this.#withAllErrorsEnabled();
  }

  setErrors(errors) {
    return this.setError(errors);
  }

  forgetError(field) {
    return this.clearErrors(resolveName(field));
  }

  // Hooks for subclasses around a request.

  _resetBeforeSubmit() {
    this.wasSuccessful = false;
    this.recentlySuccessful = false;
    clearTimeout(this.#recentlySuccessfulTimeout);
  }

  _markAsSuccessful() {
    this.clearErrors();
    this.wasSuccessful = true;
    this.recentlySuccessful = true;
    this.#recentlySuccessfulTimeout = setTimeout(
      () => (this.recentlySuccessful = false),
      config.get('form.recentlySuccessfulDuration'),
    );
  }

  _finishProcessing() {
    this.processing = false;
    this.progress = null;
  }

  _takeOptimistic(fromOptions) {
    const callback = fromOptions ?? this._pendingOptimistic ?? undefined;
    this._pendingOptimistic = null;
    return callback;
  }

  _remember() {
    if (!this.#rememberKey || isServerRendering()) {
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
