import { tracked } from '@glimmer/tracking';
import {
  config,
  type HttpProgressEvent,
  hasFiles,
  http,
  HttpCancelledError,
  HttpResponseError,
  type Errors,
  type Method,
  type RequestPayload,
  type UrlMethodPair,
  type UseFormArguments,
  type UseHttpSubmitArguments,
  type UseHttpSubmitOptions,
  mergeDataIntoQueryString,
  objectToFormData,
  UseFormUtils,
} from '@inertiajs/core';
import { cloneDeep } from 'es-toolkit';
import { toSimpleValidationErrors } from 'laravel-precognition';

import { type FormData as Data, FormState, submitArguments } from './form-state.ts';

/** `useHttp`'s optimistic update: return the fields to change while the request runs. */
export type HttpOptimisticCallback<TForm> = (currentData: TForm) => Partial<TForm> | void;
export type HttpSubmitOptions<TResponse = unknown, TForm = Data> = UseHttpSubmitOptions<TResponse, TForm>;

/**
 * A form for JSON endpoints: the same fields, errors and states as `useForm`, but the request is a plain HTTP
 * call instead of an Inertia visit, so the page doesn't change. `await search.get('/api/search')` returns the
 * response body, also kept in `search.response`. A 422 fills `errors`; other failures throw.
 */
export class InertiaHttp<TForm extends object = Data, TResponse = unknown> extends FormState<
  TForm,
  HttpOptimisticCallback<TForm>
> {
  /** The last successful response body. */
  @tracked response: TResponse | null = null;

  #abortController: AbortController | null = null;

  constructor(
    rememberKey: string | null,
    data: TForm | (() => TForm),
    precognitionEndpoint: (() => UrlMethodPair) | null = null,
  ) {
    super({ rememberKey, data, precognitionEndpoint });
  }

  /** Without a method and URL, sends to the Precognition endpoint. */
  submit(options?: HttpSubmitOptions<TResponse, TForm>): Promise<TResponse | undefined>;
  submit(method: Method, url: string, options?: HttpSubmitOptions<TResponse, TForm>): Promise<TResponse | undefined>;
  submit(action: UrlMethodPair, options?: HttpSubmitOptions<TResponse, TForm>): Promise<TResponse | undefined>;
  submit(event: Event): Promise<TResponse | undefined>;
  submit(...args: unknown[]): Promise<TResponse | undefined> {
    const endpoint =
      this._precognitionEndpoint ??
      (() => {
        throw new Error(
          '[inertia-ember] submit() needs a method and URL, or a form made with useHttp(method, url, data).',
        );
      });
    const { method, url, options } = UseFormUtils.parseSubmitArguments(
      submitArguments(args) as UseHttpSubmitArguments as never,
      endpoint,
    ) as { method: Method; url: string; options: HttpSubmitOptions<TResponse, TForm> };
    return this.#send(method, url, options);
  }

  async #send(
    method: Method,
    url: string,
    options: HttpSubmitOptions<TResponse, TForm> = {},
  ): Promise<TResponse | undefined> {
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
    let snapshot: TForm | undefined;

    if (optimistic) {
      snapshot = cloneDeep(this.data());
      const changes = optimistic(cloneDeep(snapshot));

      if (changes) {
        this.set(changes);
      }
    }

    this.processing = true;
    options.onStart?.();

    const data = this._transformed() as RequestPayload;
    let requestUrl = url;
    let body: string | globalThis.FormData | undefined;
    let contentType: string | undefined;

    if (method === 'get') {
      [requestUrl] = mergeDataIntoQueryString(method, url, data);
    } else if (hasFiles(data)) {
      body = objectToFormData(
        data as Parameters<typeof objectToFormData>[0],
        new globalThis.FormData(),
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
        onUploadProgress: (event: HttpProgressEvent) => {
          this.progress = event;
          options.onProgress?.(event);
        },
      });

      const responseData = (response.data ? JSON.parse(response.data) : null) as TResponse;

      if (response.status >= 200 && response.status < 300) {
        this._markAsSuccessful();
        this.response = responseData;
        options.onSuccess?.(responseData, response);

        if (!this._defaultsCalledInOnSuccess) {
          this._defaults = this.data() as Record<string, unknown>;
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
          const errors = (JSON.parse(error.response.data).errors ?? {}) as Record<string, string[]>;
          const processed = (this._usesAllErrors() ? errors : toSimpleValidationErrors(errors)) as Errors;
          this.clearErrors().setError(processed);
          options.onError?.(processed);
          return undefined;
        }

        options.onHttpException?.(error.response);
        throw error;
      }

      if (error instanceof HttpCancelledError || (error as Error | undefined)?.name === 'AbortError') {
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

  get = (url: string, options?: HttpSubmitOptions<TResponse, TForm>) => this.#send('get', url, options);
  post = (url: string, options?: HttpSubmitOptions<TResponse, TForm>) => this.#send('post', url, options);
  put = (url: string, options?: HttpSubmitOptions<TResponse, TForm>) => this.#send('put', url, options);
  patch = (url: string, options?: HttpSubmitOptions<TResponse, TForm>) => this.#send('patch', url, options);
  delete = (url: string, options?: HttpSubmitOptions<TResponse, TForm>) => this.#send('delete', url, options);
  query = (url: string, options?: HttpSubmitOptions<TResponse, TForm>) => this.#send('query', url, options);

  cancel = (): void => {
    this.#abortController?.abort();
  };
}

/** An HTTP form and its fields: `search.q` reads and writes the `q` field. */
export type Http<TForm extends object = Data, TResponse = unknown> = InertiaHttp<TForm, TResponse> & TForm;

export default function useHttp<TForm extends object = Data, TResponse = unknown>(
  data?: TForm | (() => TForm),
): Http<TForm, TResponse>;
export default function useHttp<TForm extends object = Data, TResponse = unknown>(
  rememberKey: string | null | undefined,
  data: TForm | (() => TForm),
): Http<TForm, TResponse>;
export default function useHttp<TForm extends object = Data, TResponse = unknown>(
  method: Method | (() => Method),
  url: string | (() => string),
  data: TForm | (() => TForm),
): Http<TForm, TResponse>;
export default function useHttp<TForm extends object = Data, TResponse = unknown>(
  action: UrlMethodPair | (() => UrlMethodPair),
  data: TForm | (() => TForm),
): Http<TForm, TResponse>;
export default function useHttp<TForm extends object = Data, TResponse = unknown>(
  ...args: unknown[]
): Http<TForm, TResponse> {
  const { rememberKey, data, precognitionEndpoint } = UseFormUtils.parseUseFormArguments(
    ...(args as UseFormArguments<never>),
  );
  return new InertiaHttp<TForm, TResponse>(rememberKey, data as TForm, precognitionEndpoint) as Http<TForm, TResponse>;
}
