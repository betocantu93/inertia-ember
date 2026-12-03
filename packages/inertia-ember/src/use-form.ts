import {
  type CancelToken,
  type Method,
  type PageProps,
  type UrlMethodPair,
  type UseFormArguments,
  type UseFormSubmitArguments,
  type UseFormSubmitOptions,
  type VisitOptions,
  router,
  UseFormUtils,
} from '@inertiajs/core';

import { type FormData, FormState, type OptimisticCallback, submitArguments } from './form-state.ts';

export type FormSubmitOptions<TForm = FormData> = Omit<UseFormSubmitOptions, 'optimistic'> & {
  optimistic?: OptimisticCallback<TForm>;
};

/**
 * Form state for a page: `form = useForm({ title: '', body: '' })`, then `form.title`, `form.errors.title`,
 * `form.processing`, `form.post('/posts')`. Fields are tracked, so templates update as they change.
 *
 * - `useForm('CreatePost', data)` keeps the input in history across visits.
 * - `useForm('post', '/posts', data)` turns on Precognition: `form.validate('title')` checks a field
 *   against the server's rules before the form is sent, and `form.submit()` posts to that URL.
 */
export class InertiaForm<TForm extends object = FormData> extends FormState<TForm> {
  #cancelToken: CancelToken | null = null;

  constructor(
    rememberKey: string | null,
    data: TForm | (() => TForm),
    precognitionEndpoint: (() => UrlMethodPair) | null = null,
  ) {
    super({ rememberKey, data, precognitionEndpoint });
  }

  /** Without a method and URL, sends to the Precognition endpoint. */
  submit(options?: FormSubmitOptions<TForm>): void;
  submit(method: Method, url: string, options?: FormSubmitOptions<TForm>): void;
  submit(action: UrlMethodPair, options?: FormSubmitOptions<TForm>): void;
  /** As an `{{on 'submit'}}` handler: stops the browser's own submit and sends through Inertia. */
  submit(event: Event): void;
  submit(...args: unknown[]): void {
    const { method, url, options } = UseFormUtils.parseSubmitArguments(
      submitArguments(args) as UseFormSubmitArguments,
      this.#endpoint(),
    ) as { method: Method; url: string; options: FormSubmitOptions<TForm> };
    this._defaultsCalledInOnSuccess = false;
    this._cancelPendingValidation();

    const data = this._transformed();
    const optimistic = this._takeOptimistic(options.optimistic);
    const visit: VisitOptions = {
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
          this._defaults = this.data() as Record<string, unknown>;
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
      // Inertia hands the callback the page's props only; the form's data is the second argument.
      optimistic: optimistic ? (props: PageProps) => optimistic(props, data as TForm) as Partial<PageProps> : undefined,
    };

    if (method === 'delete') {
      router.delete(url, { ...visit, data } as VisitOptions);
    } else {
      router[method](url, data as never, visit);
    }
  }

  #endpoint(): () => UrlMethodPair {
    return (
      this._precognitionEndpoint ??
      (() => {
        throw new Error(
          '[inertia-ember] form.submit() needs a method and URL, or a form made with useForm(method, url, data).',
        );
      })
    );
  }

  get = (url: string, options: FormSubmitOptions<TForm> = {}): void => this.submit('get', url, options);
  post = (url: string, options: FormSubmitOptions<TForm> = {}): void => this.submit('post', url, options);
  put = (url: string, options: FormSubmitOptions<TForm> = {}): void => this.submit('put', url, options);
  patch = (url: string, options: FormSubmitOptions<TForm> = {}): void => this.submit('patch', url, options);
  delete = (url: string, options: FormSubmitOptions<TForm> = {}): void => this.submit('delete', url, options);
  query = (url: string, options: FormSubmitOptions<TForm> = {}): void => this.submit('query', url, options);

  cancel = (): void => {
    this.#cancelToken?.cancel();
  };
}

/** A form and its fields: `form.title` reads and writes the `title` field. */
export type Form<TForm extends object = FormData> = InertiaForm<TForm> & TForm;

export default function useForm<TForm extends object = FormData>(data?: TForm | (() => TForm)): Form<TForm>;
export default function useForm<TForm extends object = FormData>(
  rememberKey: string | null | undefined,
  data: TForm | (() => TForm),
): Form<TForm>;
/** With Precognition: `form.validate('email')` checks it on the server, `form.submit()` sends it there. */
export default function useForm<TForm extends object = FormData>(
  method: Method | (() => Method),
  url: string | (() => string),
  data: TForm | (() => TForm),
): Form<TForm>;
export default function useForm<TForm extends object = FormData>(
  action: UrlMethodPair | (() => UrlMethodPair),
  data: TForm | (() => TForm),
): Form<TForm>;
export default function useForm<TForm extends object = FormData>(...args: unknown[]): Form<TForm> {
  const { rememberKey, data, precognitionEndpoint } = UseFormUtils.parseUseFormArguments(
    ...(args as UseFormArguments<never>),
  );
  return new InertiaForm<TForm>(rememberKey, data as TForm, precognitionEndpoint) as Form<TForm>;
}
