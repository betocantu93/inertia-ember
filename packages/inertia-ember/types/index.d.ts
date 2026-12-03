import Component from '@glimmer/component';
import type {
  Errors,
  FormDataConvertible,
  Method,
  Page,
  PageProps,
  PendingVisit,
  Progress,
  VisitOptions,
} from '@inertiajs/core';

export { http, progress, router, socketId } from '@inertiajs/core';

type Owner = object;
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
  owner?: Owner;
  serverHead?: boolean;
  nonce?: string;
}

export function createInertiaApp(options?: CreateInertiaAppOptions): Promise<void>;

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

export class InertiaForm<TForm extends Data = Data> {
  errors: Partial<Record<keyof TForm | string, string>>;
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
  Args: { Positional: [form: InertiaForm<any>, field: string] };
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
  };
  Blocks: { default: [form: FormApi] };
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
  Element: HTMLDivElement;
  Args: {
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
  Element: HTMLDivElement;
  Args: {
    data: string;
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
