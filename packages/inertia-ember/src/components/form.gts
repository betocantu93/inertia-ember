import Component from '@glimmer/component';
import type Owner from '@ember/owner';
import { tracked } from '@glimmer/tracking';
import { hash } from '@ember/helper';
import { on } from '@ember/modifier';
import {
  type Errors,
  type FormComponentProps,
  type FormComponentSlotProps,
  type FormDataKeys,
  FormComponentResetSymbol,
  formDataToObject,
  isUrlMethodPair,
  mergeDataIntoQueryString,
  resetFormFields,
  resolveUrlMethodPairComponent,
  UseFormUtils,
  type Method,
  type Page,
  type PageProps,
  type VisitOptions,
} from '@inertiajs/core';
import type { ComponentLike, ModifierLike } from '@glint/template';
import { isEqual } from 'es-toolkit';
import type { NamedInputEvent, ValidationConfig, Validator } from 'laravel-precognition';

import { defineModifier } from '../-private/modifier.ts';
import { config } from '../config.ts';
import useForm from '../use-form.ts';

type AnyForm = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What `<Form>` yields, and what `useFormContext` returns: its state and methods. */
export type FormApi<TForm extends object = AnyForm> = Omit<
  FormComponentSlotProps<TForm>,
  'submit' | 'getData' | 'getFormData' | 'validate' | 'validator'
> & {
  /** Submit, as if `submitter` (a button) had been clicked. */
  submit(submitter?: HTMLElement | null): void;
  getData(submitter?: HTMLElement | null): TForm;
  getFormData(submitter?: HTMLElement | null): FormData;
  /** Validate a field, or the touched ones. An event passed by `{{on}}` is ignored. */
  validate(field?: FormDataKeys<TForm> | NamedInputEvent | ValidationConfig, config?: ValidationConfig | Event): void;
  validator(): Validator | null;
};

export interface FormSignature<TForm extends object = AnyForm> {
  Element: HTMLFormElement;
  Args: FormComponentProps<TForm> & {
    /** `onSuccess`/`onError` and the other visit callbacks. */
    onFlash?: VisitOptions['onFlash'];
    onCancelToken?: VisitOptions['onCancelToken'];
  };
  Blocks: { default: [form: FormApi<TForm>] };
}

const contexts = new WeakMap<Element, FormApi>();

/**
 * A `<Form>` typed by its fields, like `createForm<T>()` in the Vue and Svelte adapters:
 *
 *   const PostForm = createForm<{ title: string; body: string }>();
 *
 *   <template><PostForm @action="/posts" @method="post" as |form|>{{form.errors.title}}</PostForm></template>
 *
 * It's the same component; the type checks field names in `errors`, `reset`, `@resetOnSuccess` and the rest.
 */
export function createForm<TForm extends object = AnyForm>(): ComponentLike<FormSignature<TForm>> {
  return Form as unknown as ComponentLike<FormSignature<TForm>>;
}

/**
 * The `<Form>` around an element, for components inside a form that weren't handed its block params:
 * `useFormContext(element)?.errors.email`. Returns undefined outside a `<Form>`.
 */
export function useFormContext<TForm extends object = AnyForm>(
  element: Element | null | undefined,
): FormApi<TForm> | undefined {
  const form = element?.closest?.('form');
  return form ? (contexts.get(form) as FormApi<TForm> | undefined) : undefined;
}

const noop = (): undefined => undefined;

type Setup = (element: HTMLFormElement) => () => void;

class Register {
  teardownCallback: (() => void) | undefined;

  install(element: HTMLFormElement, positional: unknown[]): void {
    const [callback] = positional as [Setup];
    this.teardownCallback = callback(element);
  }

  update(): void {}

  teardown(): void {
    this.teardownCallback?.();
  }
}

const register = defineModifier(Register) as unknown as ModifierLike<{
  Element: HTMLFormElement;
  Args: { Positional: [callback: Setup] };
}>;

type Data = Record<string, unknown>;

/**
 * A plain HTML form that submits through Inertia. Fields are read from the DOM by their `name`, so no
 * state is needed:
 *
 *   <Form @action="/posts" @method="post" as |form|>
 *     <input name="title" />
 *     {{#if form.errors.title}}<p>{{form.errors.title}}</p>{{/if}}
 *     <button disabled={{form.processing}}>Save</button>
 *   </Form>
 *
 * Arguments: `@action` (a URL or a `{ url, method }` pair), `@method`, `@headers`, `@errorBag`,
 * `@transform`, `@options`, `@resetOnSuccess`, `@resetOnError` (true or field names),
 * `@setDefaultsOnSuccess`, `@disableWhileProcessing`, `@cancelOnUnmount`, `@invalidateCacheTags`,
 * `@optimistic`, and the visit callbacks (`@onSuccess`, `@onError`, …).
 *
 * Precognition is always on: `form.validate "email"` checks one field against the server's rules (wire it with
 * `{{on "change" (fn form.validate "email")}}`), and `form.valid`, `form.invalid`, `form.touched` and
 * `form.validating` report back. `@validationTimeout` (1500ms), `@validateFiles` and `@withAllErrors` tune it.
 */
export default class Form extends Component<FormSignature> {
  @tracked isDirty = false;

  form = useForm<AnyForm>({})
    .withPrecognition(
      () => this.method,
      () => this.urlAndData()[0],
    )
    .transform(() => this.#transform(this.urlAndData()[1]));
  element!: HTMLFormElement;
  defaultData: FormData;

  constructor(owner: Owner, args: FormSignature['Args']) {
    super(owner, args);
    // Outside a browser (server rendering) there's no FormData; the form never submits there.
    this.defaultData = typeof FormData === 'undefined' ? (undefined as unknown as FormData) : new FormData();
  }

  #transform(data: Data): Data {
    return this.args.transform ? (this.args.transform(data) as Data) : data;
  }

  get method(): Method {
    const { action, method } = this.args;
    return (isUrlMethodPair(action) ? action.method : (method ?? 'get')).toLowerCase() as Method;
  }

  get action(): string {
    const action = this.args.action ?? '';
    return isUrlMethodPair(action) ? action.url : action;
  }

  get inert(): true | undefined {
    return this.args.disableWhileProcessing && this.form.processing ? true : undefined;
  }

  getFormData = (submitter?: HTMLElement | null): FormData => new FormData(this.element, submitter);

  getData = (submitter?: HTMLElement | null): Data => formDataToObject(this.getFormData(submitter)) as Data;

  urlAndData(submitter?: HTMLElement | null): [string, Data] {
    return mergeDataIntoQueryString(
      this.method,
      this.action,
      this.getData(submitter) as never,
      this.args.queryStringArrayFormat ?? 'brackets',
    ) as [string, Data];
  }

  setup = (element: HTMLFormElement): (() => void) => {
    this.element = element;
    // The form's own fields live in the DOM; `isDirty` compares against this snapshot.
    this.defaultData = this.getFormData();
    contexts.set(element, this.api);

    this.form.setValidationTimeout(this.args.validationTimeout ?? 1500);

    if (this.args.validateFiles) {
      this.form.validateFiles();
    } else {
      this.form.withoutFileValidation();
    }

    if (this.args.withAllErrors ?? config.get('form.withAllErrors')) {
      this.form.withAllErrors();
    }

    const update = (event: Event): void => this.updateDirtyState(event);
    const events = ['input', 'change', 'reset'];
    events.forEach((name) => element.addEventListener(name, update));

    return () => {
      events.forEach((name) => element.removeEventListener(name, update));
      contexts.delete(element);
      this.form._cancelPendingValidation();

      if (this.args.cancelOnUnmount) {
        this.form.cancel();
      }
    };
  };

  updateDirtyState(event: Event): void {
    const detail = (event as CustomEvent<Record<symbol, unknown> | null>).detail;

    if (event.type === 'reset' && detail?.[FormComponentResetSymbol]) {
      event.preventDefault();
    }

    this.isDirty = event.type === 'reset' ? false : !isEqual(this.getData(), formDataToObject(this.defaultData));
  }

  submit = (submitter?: HTMLElement | null): void => {
    const [url, data] = this.urlAndData(submitter);
    const args = this.args;

    if (submitter?.getAttribute?.('formtarget') === '_blank' && this.method === 'get') {
      window.open(url, '_blank');
      return;
    }

    const maybeReset = (option: boolean | string[] | undefined): void => {
      if (option === true) {
        this.reset();
      } else if (Array.isArray(option) && option.length > 0) {
        this.reset(...option);
      }
    };

    const component =
      args.component ??
      (args.instant && isUrlMethodPair(args.action) ? resolveUrlMethodPairComponent(args.action) : null);

    const optimistic = args.optimistic;
    const options: VisitOptions = {
      headers: args.headers ?? {},
      queryStringArrayFormat: args.queryStringArrayFormat ?? 'brackets',
      errorBag: args.errorBag ?? null,
      showProgress: args.showProgress ?? true,
      invalidateCacheTags: args.invalidateCacheTags ?? [],
      component,
      optimistic: optimistic
        ? (pageProps: Page['props']) => optimistic(pageProps as never, data as never) as Partial<PageProps>
        : undefined,
      onCancelToken: args.onCancelToken ?? noop,
      onBefore: args.onBefore ?? noop,
      onBeforeUpdate: args.onBeforeUpdate ?? noop,
      onStart: args.onStart ?? noop,
      onProgress: args.onProgress ?? noop,
      onFinish: args.onFinish ?? noop,
      onCancel: args.onCancel ?? noop,
      onHttpException: args.onHttpException ?? noop,
      onNetworkError: args.onNetworkError ?? noop,
      onFlash: args.onFlash ?? noop,
      onSuccess: async (page: Page) => {
        const result = await args.onSuccess?.(page);
        args.onSubmitComplete?.({ reset: this.reset, defaults: this.defaults });
        maybeReset(args.resetOnSuccess as boolean | string[] | undefined);

        if (args.setDefaultsOnSuccess === true) {
          this.defaults();
        }

        return result;
      },
      onError: (errors: Errors) => {
        args.onError?.(errors);
        maybeReset(args.resetOnError as boolean | string[] | undefined);
      },
      ...(args.options ?? {}),
    } as VisitOptions;

    // The submitter's name and value are part of this submit only.
    this.form.transform(() => this.#transform(data)).submit(this.method, url, options as never);
    this.form.transform(() => this.#transform(this.urlAndData()[1]));
  };

  handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    this.submit(event.submitter);
  };

  handleReset = (event: Event): void => {
    if (event.isTrusted) {
      event.preventDefault();
      this.reset();
    }
  };

  reset = (...fields: string[]): void => {
    resetFormFields(this.element, this.defaultData, fields);
    this.form.reset(...fields);
  };

  defaults = (): void => {
    this.defaultData = this.getFormData();
    this.isDirty = false;
  };

  clearErrors = (...fields: string[]): void => {
    this.form.clearErrors(...fields);
  };

  resetAndClearErrors = (...fields: string[]): void => {
    this.clearErrors(...fields);
    this.reset(...fields);
  };

  setError = (fieldOrFields: string | Errors, maybeValue?: Errors[string]): void => {
    this.form.setError(fieldOrFields as never, maybeValue as never);
  };

  cancel = (): void => this.form.cancel();

  validate = (
    field?: string | NamedInputEvent | ValidationConfig,
    validationConfig?: ValidationConfig | Event,
  ): void => {
    // `(fn form.validate "email")` on an event passes the event along; it isn't a config.
    const config = validationConfig instanceof Event ? undefined : validationConfig;
    this.form.validate(...UseFormUtils.mergeHeadersForValidation(field, config, this.args.headers ?? {}));
  };

  touch = (...fields: string[]): void => {
    const [field, ...rest] = fields;

    if (field !== undefined) {
      this.form.touch(field, ...rest);
    }
  };

  validator = (): Validator | null => this.form.validator();

  /** What the block gets, and what `useFormContext` returns. Getters, so it stays current. */
  get api(): FormApi {
    const self = this;
    const form = this.form;

    return {
      get errors() {
        return form.errors;
      },
      get hasErrors() {
        return form.hasErrors;
      },
      get processing() {
        return form.processing;
      },
      get progress() {
        return form.progress;
      },
      get wasSuccessful() {
        return form.wasSuccessful;
      },
      get recentlySuccessful() {
        return form.recentlySuccessful;
      },
      get isDirty() {
        return self.isDirty;
      },
      get validating() {
        return form.validating;
      },
      submit: this.submit,
      reset: this.reset,
      defaults: this.defaults,
      clearErrors: this.clearErrors,
      resetAndClearErrors: this.resetAndClearErrors,
      setError: this.setError,
      cancel: this.cancel,
      getData: this.getData,
      getFormData: this.getFormData,
      validate: this.validate,
      touch: this.touch,
      valid: form.valid,
      invalid: form.invalid,
      touched: form.touched,
      validator: this.validator,
    } as FormApi;
  }

  <template>
    <form
      action={{this.action}}
      method={{this.method}}
      inert={{this.inert}}
      {{register this.setup}}
      {{on 'submit' this.handleSubmit}}
      {{on 'reset' this.handleReset}}
      ...attributes
    >
      {{yield
        (hash
          errors=this.form.errors
          hasErrors=this.form.hasErrors
          processing=this.form.processing
          progress=this.form.progress
          wasSuccessful=this.form.wasSuccessful
          recentlySuccessful=this.form.recentlySuccessful
          isDirty=this.isDirty
          submit=this.submit
          reset=this.reset
          defaults=this.defaults
          clearErrors=this.clearErrors
          resetAndClearErrors=this.resetAndClearErrors
          setError=this.setError
          cancel=this.cancel
          getData=this.getData
          getFormData=this.getFormData
          validating=this.form.validating
          validate=this.validate
          touch=this.touch
          valid=this.form.valid
          invalid=this.form.invalid
          touched=this.form.touched
          validator=this.validator
        )
      }}
    </form>
  </template>
}
