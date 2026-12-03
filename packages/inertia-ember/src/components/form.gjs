import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { hash } from '@ember/helper';
import { on } from '@ember/modifier';
import {
  FormComponentResetSymbol,
  formDataToObject,
  isUrlMethodPair,
  mergeDataIntoQueryString,
  resetFormFields,
  resolveUrlMethodPairComponent,
  UseFormUtils,
} from '@inertiajs/core';
import { isEqual } from 'es-toolkit';

import { defineModifier } from '../-private/modifier.js';
import { config } from '../config.js';
import useForm from '../use-form.js';

const contexts = new WeakMap();

/**
 * The `<Form>` around an element, for components inside a form that weren't handed its block params:
 * `useFormContext(element)?.errors.email`. Returns undefined outside a `<Form>`.
 */
/**
 * The `<Form>` component, for parity with the Vue and Svelte adapters, where `createForm<T>()` gives a typed
 * `<Form>`. Templates in Ember aren't typed by a generic, so it returns the same component.
 */
export function createForm() {
  return Form;
}

export function useFormContext(element) {
  const form = element?.closest?.('form');
  return form ? contexts.get(form) : undefined;
}

const noop = () => undefined;

class Register {
  install(element, [callback]) {
    this.teardownCallback = callback(element);
  }

  update() {}

  teardown() {
    this.teardownCallback?.();
  }
}

const register = defineModifier(Register);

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
export default class Form extends Component {
  @tracked isDirty = false;

  form = useForm({})
    .withPrecognition(
      () => this.method,
      () => this.urlAndData()[0],
    )
    .transform(() => (this.args.transform ?? ((value) => value))(this.urlAndData()[1]));
  element = null;
  defaultData = new FormData();

  get method() {
    const { action, method } = this.args;
    return (isUrlMethodPair(action) ? action.method : (method ?? 'get')).toLowerCase();
  }

  get action() {
    const action = this.args.action ?? '';
    return isUrlMethodPair(action) ? action.url : action;
  }

  get inert() {
    return this.args.disableWhileProcessing && this.form.processing ? true : undefined;
  }

  getFormData = (submitter) => new FormData(this.element, submitter);

  getData = (submitter) => formDataToObject(this.getFormData(submitter));

  urlAndData(submitter) {
    return mergeDataIntoQueryString(
      this.method,
      this.action,
      this.getData(submitter),
      this.args.queryStringArrayFormat ?? 'brackets',
    );
  }

  setup = (element) => {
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

    const update = (event) => this.updateDirtyState(event);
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

  updateDirtyState(event) {
    if (event.type === 'reset' && event.detail?.[FormComponentResetSymbol]) {
      event.preventDefault();
    }

    this.isDirty = event.type === 'reset' ? false : !isEqual(this.getData(), formDataToObject(this.defaultData));
  }

  submit = (submitter) => {
    const [url, data] = this.urlAndData(submitter);
    const args = this.args;

    if (submitter?.getAttribute?.('formtarget') === '_blank' && this.method === 'get') {
      window.open(url, '_blank');
      return;
    }

    const maybeReset = (option) => {
      if (option === true) {
        this.reset();
      } else if (Array.isArray(option) && option.length > 0) {
        this.reset(...option);
      }
    };

    const component =
      args.component ??
      (args.instant && isUrlMethodPair(args.action) ? resolveUrlMethodPairComponent(args.action) : null);

    const options = {
      headers: args.headers ?? {},
      queryStringArrayFormat: args.queryStringArrayFormat ?? 'brackets',
      errorBag: args.errorBag ?? null,
      showProgress: args.showProgress ?? true,
      invalidateCacheTags: args.invalidateCacheTags ?? [],
      component,
      optimistic: args.optimistic ? (pageProps) => args.optimistic(pageProps, data) : undefined,
      onCancelToken: args.onCancelToken ?? noop,
      onBefore: args.onBefore ?? noop,
      onStart: args.onStart ?? noop,
      onProgress: args.onProgress ?? noop,
      onFinish: args.onFinish ?? noop,
      onCancel: args.onCancel ?? noop,
      onHttpException: args.onHttpException ?? noop,
      onNetworkError: args.onNetworkError ?? noop,
      onFlash: args.onFlash ?? noop,
      onSuccess: async (...successArgs) => {
        const result = await args.onSuccess?.(...successArgs);
        args.onSubmitComplete?.({ reset: this.reset, defaults: this.defaults });
        maybeReset(args.resetOnSuccess);

        if (args.setDefaultsOnSuccess === true) {
          this.defaults();
        }

        return result;
      },
      onError: (...errorArgs) => {
        args.onError?.(...errorArgs);
        maybeReset(args.resetOnError);
      },
      ...(args.options ?? {}),
    };

    // The submitter's name and value are part of this submit only.
    this.form.transform(() => (args.transform ?? ((value) => value))(data)).submit(this.method, url, options);
    this.form.transform(() => (this.args.transform ?? ((value) => value))(this.urlAndData()[1]));
  };

  handleSubmit = (event) => {
    event.preventDefault();
    this.submit(event.submitter);
  };

  handleReset = (event) => {
    if (event.isTrusted) {
      event.preventDefault();
      this.reset();
    }
  };

  reset = (...fields) => {
    resetFormFields(this.element, this.defaultData, fields);
    this.form.reset(...fields);
  };

  defaults = () => {
    this.defaultData = this.getFormData();
    this.isDirty = false;
  };

  clearErrors = (...fields) => this.form.clearErrors(...fields);

  resetAndClearErrors = (...fields) => {
    this.clearErrors(...fields);
    this.reset(...fields);
  };

  setError = (fieldOrFields, maybeValue) => this.form.setError(fieldOrFields, maybeValue);

  cancel = () => this.form.cancel();

  validate = (field, validationConfig) => {
    // `(fn form.validate "email")` on an event passes the event along; it isn't a config.
    const config = validationConfig instanceof Event ? undefined : validationConfig;
    return this.form.validate(...UseFormUtils.mergeHeadersForValidation(field, config, this.args.headers ?? {}));
  };

  touch = (field, ...fields) => this.form.touch(field, ...fields);

  validator = () => this.form.validator();

  /** What the block gets, and what `useFormContext` returns. Getters, so it stays current. */
  get api() {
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
    };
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
