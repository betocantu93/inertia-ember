import { router, UseFormUtils } from '@inertiajs/core';

import { FormState } from './form-state.js';

/**
 * Form state for a page: `form = useForm({ title: '', body: '' })`, then `form.title`, `form.errors.title`,
 * `form.processing`, `form.post('/posts')`. Fields are tracked, so templates update as they change.
 *
 * - `useForm('CreatePost', data)` keeps the input in history across visits.
 * - `useForm('post', '/posts', data)` turns on Precognition: `form.validate('title')` checks a field
 *   against the server's rules before the form is sent, and `form.submit()` posts to that URL.
 */
export class InertiaForm extends FormState {
  #cancelToken = null;

  constructor(rememberKey, data, precognitionEndpoint = null) {
    super({ rememberKey, data, precognitionEndpoint });
  }

  submit(...args) {
    const { method, url, options } = UseFormUtils.parseSubmitArguments(args, this.#endpoint());
    this._defaultsCalledInOnSuccess = false;
    this._cancelPendingValidation();

    const data = this._transformed();
    const visit = {
      ...options,
      onCancelToken: (token) => {
        this.#cancelToken = token;
        return options.onCancelToken?.(token);
      },
      onBefore: (event) => {
        this._resetBeforeSubmit();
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
        this._markAsSuccessful();
        const result = options.onSuccess ? await options.onSuccess(page) : null;

        if (!this._defaultsCalledInOnSuccess) {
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
        this._finishProcessing();
        this.#cancelToken = null;
        return options.onFinish?.(event);
      },
      optimistic: this._takeOptimistic(options.optimistic),
    };

    if (method === 'delete') {
      router.delete(url, { ...visit, data });
    } else {
      router[method](url, data, visit);
    }
  }

  #endpoint() {
    return (
      this._precognitionEndpoint ??
      (() => {
        throw new Error(
          '[inertia-ember] form.submit() needs a method and URL, or a form made with useForm(method, url, data).',
        );
      })
    );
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
}

export default function useForm(...args) {
  const { rememberKey, data, precognitionEndpoint } = UseFormUtils.parseUseFormArguments(...args);
  return new InertiaForm(rememberKey, data, precognitionEndpoint);
}
