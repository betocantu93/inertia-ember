import Component from '@glimmer/component';
import type {
  Errors,
  FormDataConvertible,
  HttpClient,
  HttpResponse,
  LiveOption,
  Method,
  Page,
  PageProps,
  PendingVisit,
  Progress,
  VisitOptions,
} from '@inertiajs/core';
import type { Validator } from 'laravel-precognition';

export { http, progress, router, socketId } from '@inertiajs/core';

type Owner = object;
/** An Ember owner, such as the one `createOwner` builds. */
type EmberOwner = object & { lookup(fullName: string): unknown; destroy(): void };
type Data = Record<string, FormDataConvertible>;
type UrlMethodPair = { url: string; method: Method };
type PrefetchMode = 'hover' | 'click' | 'mount';
/** A modifier, typed the way Glint reads one; no `ember-modifier` needed. */
interface Modifier<S> {
  readonly __signature__?: S;
}

export interface CreateInertiaAppOptions {
  id?: string;
  resolve?: (name: string, page: Page) => unknown;
  layout?: (name: string, page: Page) => unknown;
  title?: (title: string, page: Page) => string;
  progress?:
    | false
    | {
        delay?: number;
        color?: string;
        includeCSS?: boolean;
        showSpinner?: boolean;
      };
  defaults?: Record<string, unknown>;
  page?: Page;
  /**
   * An owner for services and `@service`. A function is called once in the browser and once per page on the
   * server, so no state leaks from one visitor to the next.
   */
  owner?: Owner | (() => Owner | Promise<Owner>);
  serverHead?: boolean;
  nonce?: string;
  /** A replacement HTTP client for Inertia's requests. */
  http?: HttpClient;
  /** Live props transport, such as `echo(instance)` from `inertia-ember/echo`. */
  live?: LiveOption;
  dev?: boolean;
}

/** In the browser it renders the app; on the server (no `window`) it resolves to the page renderer. */
export function createInertiaApp(options?: CreateInertiaAppOptions): Promise<unknown>;

/**
 * An owner with the services in `modules`, read the way Ember's strict resolver reads them:
 * `createOwner(import.meta.glob('./services/*.js', { eager: true }))`.
 */
export function createOwner(modules?: Record<string, unknown>): Promise<EmberOwner>;

/** The current page, tracked: `page.props`, `page.url`, `page.component`, `page.flash`. */
export const page: Readonly<Page<PageProps>>;
export function usePage<P extends PageProps = PageProps>(): Readonly<Page<P>>;

export const config: {
  get(key: string): unknown;
  set(key: string | Record<string, unknown>, value?: unknown): void;
  replace(values: Record<string, unknown>): void;
};

export function setLayoutProps(props: Record<string, unknown>): void;
export function setLayoutProps(name: string, props: Record<string, unknown>): void;
export function resetLayoutProps(): void;

// Hooks: each takes the component that owns it and cleans up when it is destroyed.
export function usePoll(
  owner: Owner,
  interval: number,
  requestOptions?: VisitOptions,
  options?: { autoStart?: boolean; keepAlive?: boolean },
): { readonly polling: boolean; start(): void; stop(): void };

export function usePrefetch(
  owner: Owner,
  options?: VisitOptions,
): {
  readonly isPrefetched: boolean;
  readonly isPrefetching: boolean;
  readonly lastUpdatedAt: number | null;
  flush(): void;
};

export function useRemember<T extends object>(initialState: T, key?: string): T;

export function useProp<T = unknown>(
  owner: Owner,
  name: string,
): {
  readonly value: T | undefined;
  readonly loading: boolean;
  readonly loaded: boolean;
};

// Forms
type FormOptions = Omit<VisitOptions, 'data'>;
type Field<TForm> = Extract<keyof TForm, string> | (string & {});

interface ValidationConfig {
  only?: string[];
  onBeforeValidation?: (...args: unknown[]) => boolean | void;
  onSuccess?: (response: unknown) => void;
  onValidationError?: (response: unknown) => void;
  onPrecognitionSuccess?: (response: unknown) => void;
  onException?: (error: unknown) => void;
  onFinish?: () => void;
}

/** What `useForm` and `useHttp` share: fields, errors, dirty state, defaults and Precognition. */
declare class FormState<TForm extends Data = Data> {
  errors: Partial<Record<Field<TForm>, string>>;
  processing: boolean;
  progress: Progress | null;
  wasSuccessful: boolean;
  recentlySuccessful: boolean;
  readonly isDirty: boolean;
  readonly hasErrors: boolean;
  data(): TForm;
  set(field: keyof TForm | string, value: unknown): this;
  set(values: Partial<TForm>): this;
  transform(callback: (data: TForm) => object): this;
  defaults(): this;
  defaults(field: keyof TForm, value: unknown): this;
  defaults(fields: Partial<TForm>): this;
  reset(...fields: (keyof TForm)[]): this;
  setError(field: keyof TForm | string, value: string): this;
  setError(errors: Errors): this;
  clearErrors(...fields: (keyof TForm)[]): this;
  resetAndClearErrors(...fields: (keyof TForm)[]): this;
  dontRemember(...fields: (keyof TForm)[]): this;
  optimistic(callback: (props: PageProps, data: TForm) => Partial<PageProps> | void): this;

  // Precognition: validate against the server's rules before sending.
  validating: boolean;
  withPrecognition(method: Method, url: string): this;
  withPrecognition(action: UrlMethodPair | (() => UrlMethodPair)): this;
  /** Validate a field, or the touched ones. An event passed by `{{on}}` is ignored. */
  validate(field?: Field<TForm> | ValidationConfig, config?: ValidationConfig | Event): this;
  touch(field: Field<TForm> | Field<TForm>[], ...fields: Field<TForm>[]): this;
  touched(field?: Field<TForm>): boolean;
  valid(field: Field<TForm>): boolean;
  invalid(field: Field<TForm>): boolean;
  validator(): Validator | null;
  validateFiles(): this;
  withoutFileValidation(): this;
  setValidationTimeout(duration: number): this;
  /** Keep every message per field: `errors.email` becomes a list. */
  withAllErrors(): this;
  setErrors(errors: Errors): this;
  forgetError(field: Field<TForm> | Event): this;
}

export class InertiaForm<TForm extends Data = Data> extends FormState<TForm> {
  /** Without arguments, sends to the Precognition endpoint. */
  submit(options?: FormOptions): void;
  submit(method: Method, url: string, options?: FormOptions): void;
  submit(action: UrlMethodPair, options?: FormOptions): void;
  get(url: string, options?: FormOptions): void;
  post(url: string, options?: FormOptions): void;
  put(url: string, options?: FormOptions): void;
  patch(url: string, options?: FormOptions): void;
  delete(url: string, options?: FormOptions): void;
  query(url: string, options?: FormOptions): void;
  cancel(): void;
}

export function useForm<TForm extends Data>(data: TForm | (() => TForm)): InertiaForm<TForm> & TForm;
export function useForm<TForm extends Data>(
  rememberKey: string,
  data: TForm | (() => TForm),
): InertiaForm<TForm> & TForm;
/** With Precognition: `form.validate('email')` checks it on the server, `form.submit()` sends it there. */
export function useForm<TForm extends Data>(
  method: Method | (() => Method),
  url: string | (() => string),
  data: TForm | (() => TForm),
): InertiaForm<TForm> & TForm;

interface HttpOptions<TResponse> {
  headers?: Record<string, string>;
  optimistic?: (data: Data) => Data | void;
  onBefore?: () => boolean | void;
  onStart?: () => void;
  onProgress?: (progress: Progress) => void;
  onSuccess?: (data: TResponse, response: HttpResponse) => void;
  onError?: (errors: Errors) => void;
  onHttpException?: (response: HttpResponse) => void;
  onNetworkError?: (error: Error) => void;
  onCancel?: () => void;
  onCancelToken?: (token: { cancel(): void }) => void;
  onFinish?: () => void;
}

/**
 * Form state for JSON endpoints: the request is plain HTTP, so the page stays. Resolves to the response body,
 * or `undefined` after a 422 (which fills `errors`). Other failures reject.
 */
export class InertiaHttp<TForm extends Data = Data, TResponse = unknown> extends FormState<TForm> {
  response: TResponse | null;
  submit(options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  submit(method: Method, url: string, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  submit(action: UrlMethodPair, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  get(url: string, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  post(url: string, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  put(url: string, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  patch(url: string, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  delete(url: string, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  query(url: string, options?: HttpOptions<TResponse>): Promise<TResponse | undefined>;
  cancel(): void;
}

export function useHttp<TForm extends Data, TResponse = unknown>(
  data: TForm | (() => TForm),
): InertiaHttp<TForm, TResponse> & TForm;
export function useHttp<TForm extends Data, TResponse = unknown>(
  rememberKey: string,
  data: TForm | (() => TForm),
): InertiaHttp<TForm, TResponse> & TForm;
export function useHttp<TForm extends Data, TResponse = unknown>(
  method: Method | (() => Method),
  url: string | (() => string),
  data: TForm | (() => TForm),
): InertiaHttp<TForm, TResponse> & TForm;

// Modifiers
interface LinkOptions {
  href?: string | UrlMethodPair;
  method?: Method;
  data?: Data;
  replace?: boolean;
  preserveScroll?: boolean;
  preserveState?: boolean;
  preserveUrl?: boolean;
  only?: string[];
  except?: string[];
  reset?: string[];
  headers?: Record<string, string>;
  queryStringArrayFormat?: 'brackets' | 'indices';
  async?: boolean;
  prefetch?: boolean | PrefetchMode | PrefetchMode[];
  cacheFor?: number | string | (number | string)[];
  cacheTags?: string | string[];
  viewTransition?: boolean;
  component?: string;
  instant?: boolean;
  pageProps?: Record<string, unknown>;
  onBefore?: (visit: PendingVisit) => boolean | void;
  onStart?: (visit: PendingVisit) => void;
  onProgress?: (progress: Progress) => void;
  onFinish?: (visit: PendingVisit) => void;
  onCancel?: () => void;
  onSuccess?: (page: Page) => void;
  onError?: (errors: Errors) => void;
  onFlash?: (flash: Record<string, unknown>) => void;
  onPrefetching?: (visit: PendingVisit) => void;
  onPrefetched?: (response: unknown) => void;
}

export const inertia: Modifier<{
  Element: HTMLElement;
  Args: { Named: LinkOptions };
}>;
export const bind: Modifier<{
  Element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  Args: {
    Positional: [form: FormState<any>, field: string];
    /** Validate with Precognition: `true` on `change`, or the event to listen for. */
    Named: { validate?: boolean | string };
  };
}>;

// Components
export default class App extends Component {}
export { App };

export class Link extends Component<{
  Element: HTMLAnchorElement | HTMLButtonElement | HTMLSpanElement;
  Args: LinkOptions & { as?: 'a' | 'button' | string };
  Blocks: { default: [] };
}> {}

export interface FormApi {
  errors: Errors;
  hasErrors: boolean;
  processing: boolean;
  progress: Progress | null;
  wasSuccessful: boolean;
  recentlySuccessful: boolean;
  isDirty: boolean;
  submit(submitter?: HTMLElement): void;
  reset(...fields: string[]): void;
  defaults(): void;
  clearErrors(...fields: string[]): void;
  resetAndClearErrors(...fields: string[]): void;
  setError(field: string | Errors, value?: string): void;
  cancel(): void;
  getData(submitter?: HTMLElement): Record<string, unknown>;
  getFormData(submitter?: HTMLElement): FormData;
  // Precognition, against the form's action.
  validating: boolean;
  validate(field?: string | ValidationConfig, config?: ValidationConfig | Event): void;
  touch(field: string | string[], ...fields: string[]): void;
  touched(field?: string): boolean;
  valid(field: string): boolean;
  invalid(field: string): boolean;
  validator(): Validator | null;
}

export class Form extends Component<{
  Element: HTMLFormElement;
  Args: Omit<LinkOptions, 'href' | 'data' | 'prefetch' | 'cacheFor'> & {
    action?: string | UrlMethodPair;
    errorBag?: string;
    showProgress?: boolean;
    transform?: (data: Record<string, unknown>) => Record<string, unknown>;
    options?: FormOptions;
    resetOnSuccess?: boolean | string[];
    resetOnError?: boolean | string[];
    setDefaultsOnSuccess?: boolean;
    disableWhileProcessing?: boolean;
    cancelOnUnmount?: boolean;
    invalidateCacheTags?: string | string[];
    optimistic?: (props: PageProps, data: Record<string, unknown>) => Partial<PageProps> | void;
    onSubmitComplete?: (form: { reset: FormApi['reset']; defaults: FormApi['defaults'] }) => void;
    /** Debounce for Precognition validation, in milliseconds (1500). */
    validationTimeout?: number;
    validateFiles?: boolean;
    withAllErrors?: boolean;
  };
  Blocks: { default: [form: FormApi] };
}> {}

/** The same `<Form>`: parity with `createForm<T>()` in the Vue and Svelte adapters. */
export function createForm(): typeof Form;

/** The API of the `<Form>` around an element, for components inside it. */
export function useFormContext(element: Element): FormApi | undefined;

/** Content that only renders in the browser; server rendering shows `<:fallback>`. */
export class WhenMounted extends Component<{
  Blocks: { default: []; fallback: [] };
}> {}

export class Head extends Component<{
  Args: { title?: string };
  Blocks: { default: [] };
}> {}

export class Deferred extends Component<{
  Args: { data: string | string[] };
  Blocks: {
    default: [state: { reloading: boolean }];
    fallback: [];
    rescue: [];
  };
}> {}

export class WhenVisible extends Component<{
  Element: HTMLElement;
  Args: {
    /** The wrapper's tag (`div`). */
    as?: string;
    data?: string | string[];
    params?: VisitOptions;
    buffer?: number;
    always?: boolean;
  };
  Blocks: { default: [state: { fetching: boolean }]; fallback: [] };
}> {}

interface InfiniteScrollSlot {
  loading: boolean;
  loadingPrevious: boolean;
  loadingNext: boolean;
  hasMore: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  fetch(options?: VisitOptions): void;
  autoMode: boolean;
  manualMode: boolean;
}

export class InfiniteScroll extends Component<{
  Element: HTMLElement;
  Args: {
    data: string;
    /** The wrapper's tag (`div`); `ul` when the items are `<li>`. */
    as?: string;
    buffer?: number;
    manual?: boolean;
    manualAfter?: number;
    preserveUrl?: boolean;
    reverse?: boolean;
    autoScroll?: boolean;
    onlyNext?: boolean;
    onlyPrevious?: boolean;
    params?: VisitOptions;
    itemsElement?: string | HTMLElement;
    startElement?: string | HTMLElement;
    endElement?: string | HTMLElement;
  };
  Blocks: {
    default: [
      state: {
        loading: boolean;
        loadingPrevious: boolean;
        loadingNext: boolean;
      },
    ];
    previous: [InfiniteScrollSlot];
    next: [InfiniteScrollSlot];
    loading: [InfiniteScrollSlot];
  };
}> {}
