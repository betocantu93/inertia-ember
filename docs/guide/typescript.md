# TypeScript and Glint

inertia-ember is written in TypeScript and ships its types. [Glint](https://typed-ember.gitbook.io/glint) checks
`.gts` templates against them, the way `tsc` checks TSX and `vue-tsc` checks single-file components. Use
`ember-tsc --noEmit` where you'd use `tsc`.

## Shared props, flash data and errors

The same `InertiaConfig` the React, Vue and Svelte adapters read types the shared props, the flash data and the error
values everywhere: `@props`, `page`, `usePage()`, `useForm` and `<Form>`.

```ts
// resources/js/types.ts
declare module '@inertiajs/core' {
  export interface InertiaConfig {
    sharedPageProps: { auth: { user: User | null } };
    flashDataType: { toast?: string };
    errorValueType: string;
  }
}
```

The demo's, with the types of the props its Rust handlers send:

<<< @/../demo/resources/js/types.ts

## Page props

`PageSignature<Props>` gives a page its `@props`: yours, the shared ones and `errors`. Glint checks the template
against it, so `{{@props.idea.titel}}` is an error. `LayoutSignature` does the same for layouts.

```gts
interface Props {
  idea: Idea;
  similar?: Idea[]; // deferred: undefined until it arrives
}

export default class Show extends Component<PageSignature<Props>> {
  form = useForm({ title: this.args.props.idea.title }); // form.title: string, form.errors.title

  <template>…</template>
}
```

## Forms

`useForm<T>` and `useHttp<T, Response>` are generic over their fields, dot paths included:
`form.set('address.city', …)` is checked. `createForm<T>()` gives a `<Form>` whose block knows its field names.

## Signatures

Every component and modifier exports its Glint signature (`LinkSignature`, `FormSignature`, `BindSignature`, …), for
wrapping them in your own components. `head-key` is a known attribute.
