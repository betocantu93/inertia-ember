// The shapes the Rust handlers send. `Timestamp`s arrive as strings.

export interface Idea {
  id: number;
  title: string;
  body: string;
  category: string;
  votes: number;
  created_at: string;
  updated_at: string;
}

export interface Comment {
  id: number;
  idea_id: number;
  author: string;
  body: string;
  created_at: string;
  updated_at: string;
}

/** What the idea forms send (IdeaInput on the server). */
export interface IdeaInput {
  title: string;
  category: string;
  body: string;
}

/** `inertia::scroll_with(...)` of a paginator. */
export interface Paginated<T> {
  data: T[];
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

// Props every page gets (HandleInertiaRequests::share) and the flash data, for `@props`, `page` and `usePage()`.
declare module '@inertiajs/core' {
  export interface InertiaConfig {
    sharedPageProps: {
      appName: string;
      laravelVersion: string;
      status: string | null;
    };
    flashDataType: {
      toast?: string;
    };
    errorValueType: string;
  }
}
