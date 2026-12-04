import { cached, tracked } from '@glimmer/tracking';
import { trackedObject } from '@ember/reactive/collections';
import {
  type ErrorValue,
  type Errors,
  type FormDataConvertible,
  type FormDataErrors,
  type FormDataKeys,
  type FormDataValues,
  type Method,
  type PageProps,
  type Progress,
  type UrlMethodPair,
  type UseFormWithPrecognitionArguments,
  router,
  UseFormUtils,
} from '@inertiajs/core';
import { cloneDeep, isEqual } from 'es-toolkit';
import { get, has, set } from 'es-toolkit/compat';
import {
  type NamedInputEvent,
  type ValidationConfig,
  type ValidationErrors,
  type Validator,
  createValidator,
  resolveName,
  toSimpleValidationErrors,
} from 'laravel-precognition';

import { isServerRendering } from './-private/environment.ts';
import { config } from './config.ts';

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

const isEvent = (value: unknown): value is Event => typeof Event !== 'undefined' && value instanceof Event;

/** Drops the event an `{{on}}` handler adds, so `{{on 'click' form.reset}}` means `form.reset()`. */
export const withoutEvents = <T>(args: T[]): T[] => args.filter((arg) => !isEvent(arg));

/** `submit`'s arguments without an event, whose default (a full-page form post) it stops: `{{on 'submit' form.submit}}`. */
export const submitArguments = (args: unknown[]): unknown[] => {
  args.filter(isEvent).forEach((event) => event.preventDefault());
  return withoutEvents(args);
};

/** The default shape of a form's data. */
export type FormData = Record<string, FormDataConvertible>;
/** A field of `TForm`: a key, or a dot path into nested objects and arrays (`address.city`, `tags.0`). */
export type FormField<TForm> = FormDataKeys<TForm>;
/** Rolls `optimistic` changes onto the page's props, and back if the request fails. */
export type OptimisticCallback<TForm> = (props: PageProps, data: TForm) => Partial<PageProps> | void;

export interface FormStateOptions<TForm> {
  rememberKey?: string | null;
  data?: TForm | (() => TForm);
  precognitionEndpoint?: (() => UrlMethodPair) | null;
}

interface Remembered {
  data?: Record<string, unknown>;
  errors?: Errors;
}

type Store = Record<string, unknown>;

/**
 * What `useForm` and `useHttp` share: tracked fields, errors, dirty state, defaults, history (remember) and
 * Precognition. Subclasses add how the form is sent.
 */
export class FormState<
  TForm extends object = FormData,
  TOptimistic extends (...args: never[]) => unknown = OptimisticCallback<TForm>,
> {
  /** Errors by field, from the server or from Precognition. Typed by `errorValueType` in your `InertiaConfig`. */
  @tracked errors: FormDataErrors<TForm> = {} as FormDataErrors<TForm>;
  @tracked processing = false;
  @tracked progress: Progress | null = null;
  @tracked wasSuccessful = false;
  @tracked recentlySuccessful = false;
  @tracked validating = false;
  @tracked _defaults: Store;
  @tracked _touched: string[] = [];
  @tracked _valid: string[] = [];
  @tracked _keysVersion = 0;

  #store: Store;
  // Field names, kept out of tracking so data() can run while defaults change.
  #keys: string[] = [];
  #rememberKey: string | null;
  #resolveData: () => Store;
  #isDataFunction: boolean;
  #transform: (data: TForm) => object = (data) => data;
  #recentlySuccessfulTimeout: ReturnType<typeof setTimeout> | undefined;
  #rememberExcludeKeys: string[] = [];
  #validator: Validator | null = null;
  #validationTimeout = 1500;
  #withAllErrors: boolean | null = null;

  _precognitionEndpoint: (() => UrlMethodPair) | null = null;
  _defaultsCalledInOnSuccess = false;
  _pendingOptimistic: TOptimistic | null = null;

  constructor({ rememberKey = null, data, precognitionEndpoint = null }: FormStateOptions<TForm> = {}) {
    const source = (data ?? {}) as Store | (() => Store);
    this.#rememberKey = rememberKey;
    this.#isDataFunction = typeof source === 'function';
    this.#resolveData = () => (typeof source === 'function' ? source() : source);

    const restored =
      rememberKey && !isServerRendering() ? (router.restore(rememberKey) as Remembered | undefined) : null;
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
    this.errors = (restored?.errors ?? {}) as FormDataErrors<TForm>;

    for (const key of this.#keys) {
      if (!RESERVED.has(key)) {
        this.#defineField(key);
      }
    }

    this.#bindMethods();

    if (precognitionEndpoint) {
      this.withPrecognition(precognitionEndpoint);
    }
  }

  // Bound once, so a template can pass `form.reset` or `form.submit` on its own, as `{{on 'click' form.reset}}`.
  #bindMethods(): void {
    for (let proto = Object.getPrototypeOf(this); proto && proto !== Object.prototype;) {
      for (const name of Object.getOwnPropertyNames(proto)) {
        const { value } = Object.getOwnPropertyDescriptor(proto, name) ?? {};

        if (
          name !== 'constructor' &&
          !name.startsWith('_') &&
          typeof value === 'function' &&
          !Object.hasOwn(this, name)
        ) {
          Object.defineProperty(this, name, { value: value.bind(this), configurable: true, writable: true });
        }
      }

      proto = Object.getPrototypeOf(proto);
    }
  }

  #defineField(key: string): void {
    if (Object.prototype.hasOwnProperty.call(this, key)) {
      return;
    }

    Object.defineProperty(this, key, {
      enumerable: true,
      configurable: true,
      get: () => this.#store[key],
      set: (value: unknown) => this.set(key as never, value as never),
    });
  }

  @cached
  get isDirty(): boolean {
    void this._keysVersion;
    const defaults = this._defaults;
    const keys = this.#keys;

    if (keys.length !== Object.keys(defaults).length) {
      return true;
    }

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;

      if (!Object.prototype.hasOwnProperty.call(defaults, key)) {
        return true;
      }

      const current = this.#store[key];
      const expected = defaults[key];

      if (!Object.is(current, expected) && !isEqual(current, expected)) {
        return true;
      }
    }

    return false;
  }

  get hasErrors(): boolean {
    return Object.keys(this.errors).length > 0;
  }

  /** The form's fields as a plain object. */
  data(): TForm {
    return this.#keys.reduce<Store>((carry, key) => {
      carry[key] = cloneDeep(this.#store[key]);
      return carry;
    }, {}) as TForm;
  }

  /** Set a field, or several with an object. Dot paths such as `address.city` reach into nested objects. */
  set<K extends FormField<TForm>>(field: K, value: FormDataValues<TForm, K>): this;
  set(values: Partial<TForm>): this;
  set(path: string | Partial<TForm>, value?: unknown): this {
    if (typeof path === 'object') {
      Object.entries(path).forEach(([key, item]) => this.#setPath(key, item));
      return this;
    }

    return this.#setPath(path, value);
  }

  #setPath(path: string, value: unknown): this {
    const [root = '', ...rest] = String(path).split('.');

    if (!this.#keys.includes(root)) {
      this.#keys.push(root);
      this._keysVersion++;

      if (!RESERVED.has(root)) {
        this.#defineField(root);
      }
    }

    if (rest.length === 0) {
      this.#store[root] = value;
    } else {
      const next = cloneDeep((this.#store[root] ?? {}) as object);
      set(next, rest.join('.'), value);
      this.#store[root] = next;
    }

    this._remember();
    return this;
  }

  /** Change the data before it's sent: `form.transform((data) => ({ ...data, remember: true }))`. */
  transform(callback: (data: TForm) => object): this {
    this.#transform = callback;
    return this;
  }

  /** The data as it will be sent: `data()` through `transform`. */
  _transformed(): Record<string, unknown> {
    return this.#transform(this.data()) as Record<string, unknown>;
  }

  /** Make the current data the defaults, or set some of them: `defaults('email', '')`, `defaults({ … })`. */
  defaults(): this;
  defaults<K extends FormField<TForm>>(field: K, value: FormDataValues<TForm, K>): this;
  defaults(fields: Partial<TForm>): this;
  defaults(fieldOrFields?: string | Partial<TForm>, maybeValue?: unknown): this {
    if (this.#isDataFunction) {
      throw new Error('[inertia-ember] You cannot call defaults() when the form data is a function.');
    }

    this._defaultsCalledInOnSuccess = true;

    if (fieldOrFields === undefined) {
      this._defaults = this.data() as Store;
    } else if (typeof fieldOrFields === 'string') {
      this._defaults = set(cloneDeep(this._defaults), fieldOrFields, maybeValue);
    } else {
      this._defaults = Object.assign(cloneDeep(this._defaults), fieldOrFields);
    }

    for (const key of Object.keys(this._defaults)) {
      if (!this.#keys.includes(key)) {
        this.#keys.push(key);
        this._keysVersion++;
        this.#store[key] = cloneDeep(this._defaults[key]);
        this.#defineField(key);
      }
    }

    this.#validator?.defaults(this._defaults);
    return this;
  }

  /** Back to the defaults, all fields or the ones named. */
  reset(...fields: FormField<TForm>[]): this;
  /** As an `{{on}}` handler: the event is ignored and every field resets. */
  reset(event: Event): this;
  reset(...args: Array<FormField<TForm> | Event>): this {
    const fields = withoutEvents(args) as FormField<TForm>[];
    const source = cloneDeep(this.#isDataFunction ? this.#resolveData() : this._defaults);

    if (fields.length === 0) {
      if (this.#isDataFunction) {
        this._defaults = cloneDeep(source);
      }

      Object.keys(source).forEach((key) => (this.#store[key] = source[key]));
    } else {
      (fields as string[])
        .filter((field) => has(source, field))
        .forEach((field) => {
          if (this.#isDataFunction) {
            this._defaults = set(cloneDeep(this._defaults), field, get(source, field));
          }

          this.#setPath(field, get(source, field));
        });
    }

    this.#validator?.reset(...(fields as string[]));
    this._remember();
    return this;
  }

  setError(field: FormField<TForm>, value: ErrorValue): this;
  setError(errors: FormDataErrors<TForm> | Errors): this;
  setError(fieldOrFields: string | Errors, maybeValue?: ErrorValue): this {
    const errors = typeof fieldOrFields === 'string' ? { [fieldOrFields]: maybeValue } : fieldOrFields;
    this.errors = { ...this.errors, ...errors } as FormDataErrors<TForm>;
    this.#validator?.setErrors(this.errors as ValidationErrors);
    this._remember();
    return this;
  }

  clearErrors(...fields: FormField<TForm>[]): this;
  clearErrors(event: Event): this;
  clearErrors(...args: Array<FormField<TForm> | Event>): this {
    const names = withoutEvents(args) as string[];
    this.errors = (
      names.length === 0
        ? {}
        : Object.fromEntries(Object.entries(this.errors).filter(([field]) => !names.includes(field)))
    ) as FormDataErrors<TForm>;

    const validator = this.#validator;

    if (validator) {
      if (names.length === 0) {
        validator.setErrors({});
      } else {
        names.forEach((field) => validator.forgetError(field));
      }
    }

    this._remember();
    return this;
  }

  resetAndClearErrors(...fields: FormField<TForm>[]): this;
  resetAndClearErrors(event: Event): this;
  resetAndClearErrors(...args: Array<FormField<TForm> | Event>): this {
    const fields = withoutEvents(args) as FormField<TForm>[];
    this.reset(...fields);
    this.clearErrors(...fields);
    return this;
  }

  /** Leave these fields out of history (passwords, say) when the form has a remember key. */
  dontRemember(...keys: FormField<TForm>[]): this {
    this.#rememberExcludeKeys = keys as string[];
    this._remember();
    return this;
  }

  /** Apply `callback` right away and roll it back if the request fails. */
  optimistic(callback: TOptimistic): this {
    this._pendingOptimistic = callback;
    return this;
  }

  // Precognition: validate on the server before the form is sent.

  /**
   * Validate against the server's rules as the user types: `useForm('post', '/users', data)` or
   * `form.withPrecognition('post', '/users')`, then `form.validate('email')`.
   */
  withPrecognition(...args: UseFormWithPrecognitionArguments): this {
    const endpoint = UseFormUtils.createWayfinderCallback(...args);
    this._precognitionEndpoint = endpoint;

    if (!this.#validator) {
      const validator = createValidator((client) => {
        const { method, url } = (this._precognitionEndpoint ?? endpoint)();
        return client[method as Exclude<Method, never>](url, cloneDeep(this._transformed()));
      }, cloneDeep(this._defaults));

      validator
        .on('validatingChanged', () => (this.validating = validator.validating()))
        .on('validatedChanged', () => (this._valid = validator.valid()))
        .on('touchedChanged', () => (this._touched = validator.touched()))
        .on('errorsChanged', () => {
          const errors = this.#withAllErrorsEnabled()
            ? validator.errors()
            : toSimpleValidationErrors(validator.errors());

          this.errors = { ...errors } as FormDataErrors<TForm>;
          this._valid = validator.valid();
          this._remember();
        });

      this.#validator = validator;
    }

    return this;
  }

  #requireValidator(method: string): Validator {
    if (!this.#validator) {
      throw new Error(
        `[inertia-ember] form.${method}() needs Precognition: create the form with useForm(method, url, data) or call withPrecognition() first.`,
      );
    }

    return this.#validator;
  }

  #withAllErrorsEnabled(): boolean {
    return this.#withAllErrors ?? Boolean(config.get('form.withAllErrors'));
  }

  /** The Precognition validator, or null without Precognition. */
  validator(): Validator | null {
    return this.#validator;
  }

  /**
   * Validate one field, or the touched ones without an argument. Takes a field name, an input event, or
   * a config such as `{ only: ['email'], onSuccess, onValidationError }`.
   */
  validate = (
    field?: FormField<TForm> | NamedInputEvent | ValidationConfig,
    validationConfig?: ValidationConfig | Event,
  ): this => {
    const validator = this.#requireValidator('validate');

    // `{{on "change" (fn form.validate "email")}}` passes the event as the second argument.
    let options = isEvent(validationConfig) ? undefined : validationConfig;
    let input: string | NamedInputEvent | undefined;

    if (field && typeof field === 'object' && !('target' in field)) {
      options = field;
    } else {
      input = field as string | NamedInputEvent | undefined;
    }

    if (input === undefined) {
      validator.validate(options);
    } else {
      const name = resolveName(input);
      validator.validate(name, get(this._transformed(), name), options);
    }

    return this;
  };

  touch = (field: FormField<TForm> | FormField<TForm>[] | NamedInputEvent, ...fields: FormField<TForm>[]): this => {
    const validator = this.#validator;

    if (Array.isArray(field)) {
      validator?.touch(field as string[]);
    } else if (typeof field === 'string') {
      validator?.touch([field, ...(fields as string[])]);
    } else if (field) {
      validator?.touch(field);
    }

    return this;
  };

  touched = (field?: FormField<TForm>): boolean =>
    typeof field === 'string' ? this._touched.includes(field) : this._touched.length > 0;

  valid = (field: FormField<TForm>): boolean => this._valid.includes(field as string);

  invalid = (field: FormField<TForm>): boolean => (field as string) in this.errors;

  validateFiles(): this {
    this.#validator?.validateFiles();
    return this;
  }

  withoutFileValidation(): this {
    this.#validator?.withoutFileValidation();
    return this;
  }

  setValidationTimeout(duration: number): this {
    this.#validationTimeout = duration;
    this.#requireValidator('setValidationTimeout').setTimeout(duration);
    return this;
  }

  // Drop a validation that is still waiting out its debounce, so it can't reach the server after the form was
  // sent or left. The validator has no cancel(); setting the timeout rebuilds the debounce, which cancels it.
  _cancelPendingValidation(): void {
    this.#validator?.setTimeout(this.#validationTimeout);
  }

  /** Keep every message per field (`errors.email` becomes a list) instead of the first one. */
  withAllErrors(): this {
    this.#withAllErrors = true;
    return this;
  }

  _usesAllErrors(): boolean {
    return this.#withAllErrorsEnabled();
  }

  setErrors(errors: FormDataErrors<TForm> | Errors): this {
    return this.setError(errors);
  }

  forgetError(field: FormField<TForm> | NamedInputEvent): this {
    return this.clearErrors(resolveName(field as string | NamedInputEvent) as FormField<TForm>);
  }

  // Hooks for subclasses around a request.

  _resetBeforeSubmit(): void {
    this.wasSuccessful = false;
    this.recentlySuccessful = false;
    clearTimeout(this.#recentlySuccessfulTimeout);
  }

  _markAsSuccessful(): void {
    this.clearErrors();
    this.wasSuccessful = true;
    this.recentlySuccessful = true;
    this.#recentlySuccessfulTimeout = setTimeout(
      () => (this.recentlySuccessful = false),
      config.get('form.recentlySuccessfulDuration') as number,
    );
  }

  _finishProcessing(): void {
    this.processing = false;
    this.progress = null;
  }

  _takeOptimistic(fromOptions?: TOptimistic | null): TOptimistic | undefined {
    const callback = fromOptions ?? this._pendingOptimistic ?? undefined;
    this._pendingOptimistic = null;
    return callback;
  }

  _remember(): void {
    if (!this.#rememberKey || isServerRendering()) {
      return;
    }

    const data = this.data() as Store;
    this.#rememberExcludeKeys.forEach((key) => delete data[key]);
    const value = { data, errors: { ...this.errors } };

    if (!isEqual(router.restore(this.#rememberKey), value)) {
      router.remember(value, this.#rememberKey);
    }
  }
}
