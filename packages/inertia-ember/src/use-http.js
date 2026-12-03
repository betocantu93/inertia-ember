import { tracked } from '@glimmer/tracking';
import {
  config,
  hasFiles,
  http,
  HttpCancelledError,
  HttpResponseError,
  mergeDataIntoQueryString,
  objectToFormData,
  UseFormUtils,
} from '@inertiajs/core';
import { cloneDeep } from 'es-toolkit';
import { toSimpleValidationErrors } from 'laravel-precognition';

import { FormState } from './form-state.js';

/**
 * A form for JSON endpoints: the same fields, errors and states as `useForm`, but the request is a plain HTTP
 * call instead of an Inertia visit, so the page doesn't change. `await search.get('/api/search')` returns the
 * response body, also kept in `search.response`. A 422 fills `errors`; other failures throw.
 */
export class InertiaHttp extends FormState {
  @tracked response = null;

  #abortController = null;

  constructor(rememberKey, data, precognitionEndpoint = null) {
    super({ rememberKey, data, precognitionEndpoint });
  }

  submit(...args) {
    const endpoint =
      this._precognitionEndpoint ??
      (() => {
        throw new Error(
          '[inertia-ember] submit() needs a method and URL, or a form made with useHttp(method, url, data).',
        );
      });
    const { method, url, options } = UseFormUtils.parseSubmitArguments(args, endpoint);
    return this.#send(method, url, options);
  }

  async #send(method, url, options = {}) {
    if (options.onBefore?.() === false) {
      throw new Error('Request cancelled by onBefore');
    }

    this._defaultsCalledInOnSuccess = false;
    this._cancelPendingValidation();
    this._resetBeforeSubmit();

    const controller = new AbortController();
    this.#abortController = controller;
    options.onCancelToken?.({ cancel: () => controller.abort() });

    const optimistic = this._takeOptimistic(options.optimistic);
    let snapshot;

    if (optimistic) {
      snapshot = cloneDeep(this.data());
      const changes = optimistic(cloneDeep(snapshot));

      if (changes) {
        this.set(changes);
      }
    }

    this.processing = true;
    options.onStart?.();

    const data = this._transformed();
    let requestUrl = url;
    let body;
    let contentType;

    if (method === 'get') {
      [requestUrl] = mergeDataIntoQueryString(method, url, data);
    } else if (hasFiles(data)) {
      body = objectToFormData(
        data,
        new FormData(),
        null,
        config.get('form.forceIndicesArrayFormatInFormData') ? 'indices' : 'brackets',
      );
    } else {
      body = JSON.stringify(data);
      contentType = 'application/json';
    }

    try {
      const response = await http.getClient().request({
        method,
        url: requestUrl,
        data: body,
        headers: {
          Accept: 'application/json',
          ...(contentType ? { 'Content-Type': contentType } : {}),
          ...options.headers,
        },
        signal: controller.signal,
        onUploadProgress: (event) => {
          this.progress = event;
          options.onProgress?.(event);
        },
      });

      const responseData = response.data ? JSON.parse(response.data) : null;

      if (response.status >= 200 && response.status < 300) {
        this._markAsSuccessful();
        this.response = responseData;
        options.onSuccess?.(responseData, response);

        if (!this._defaultsCalledInOnSuccess) {
          this._defaults = this.data();
        }

        return responseData;
      }

      throw new HttpResponseError(`Request failed with status ${response.status}`, response, url);
    } catch (error) {
      if (snapshot) {
        this.set(snapshot);
      }

      if (error instanceof HttpResponseError) {
        if (error.response.status === 422) {
          const errors = JSON.parse(error.response.data).errors ?? {};
          const processed = this._usesAllErrors() ? errors : toSimpleValidationErrors(errors);
          this.clearErrors().setError(processed);
          options.onError?.(processed);
          return undefined;
        }

        options.onHttpException?.(error.response);
        throw error;
      }

      if (error instanceof HttpCancelledError || error?.name === 'AbortError') {
        options.onCancel?.();
        throw new HttpCancelledError('Request was cancelled', url);
      }

      options.onNetworkError?.(error instanceof Error ? error : new Error('Unknown error'));
      throw error;
    } finally {
      this._finishProcessing();

      if (this.#abortController === controller) {
        this.#abortController = null;
      }

      options.onFinish?.();
    }
  }

  get = (url, options = {}) => this.#send('get', url, options);
  post = (url, options = {}) => this.#send('post', url, options);
  put = (url, options = {}) => this.#send('put', url, options);
  patch = (url, options = {}) => this.#send('patch', url, options);
  delete = (url, options = {}) => this.#send('delete', url, options);
  query = (url, options = {}) => this.#send('query', url, options);

  cancel = () => {
    this.#abortController?.abort();
  };
}

export default function useHttp(...args) {
  const { rememberKey, data, precognitionEndpoint } = UseFormUtils.parseUseFormArguments(...args);
  return new InertiaHttp(rememberKey, data, precognitionEndpoint);
}
