import {
  createForm,
  createInertiaApp,
  createOwner,
  page,
  useForm,
  useFormContext,
  useHttp,
  usePage,
  WhenMounted,
} from 'inertia-ember';
import { echo } from 'inertia-ember/echo';
import createServer, { renderToString } from 'inertia-ember/server';

import { Form } from 'inertia-ember';

// What an app declares once, the same as in the React, Vue and Svelte adapters.
declare module '@inertiajs/core' {
  export interface InertiaConfig {
    sharedPageProps: { auth: { user: { name: string } | null } };
    flashDataType: { toast?: string };
    errorValueType: string;
  }
}

const form = useForm('post', '/ideas', { title: '', votes: 0, tags: [] as string[] });
form.title satisfies string;
form.errors.title satisfies string | undefined;
form.validate('title').touch('title');
const ok: boolean = form.valid('title') && form.invalid('votes') && form.touched();
form.setValidationTimeout(300).withAllErrors().submit();
form.set('votes', 2).reset('title').clearErrors('tags');

const search = useHttp<{ q: string }, { id: number }[]>({ q: '' });
const result: Promise<{ id: number }[] | undefined> = search.get('/api/search');
search.response?.[0]?.id;
search.optimistic((data) => ({ q: data.q.trim() }));

page.props.auth.user?.name satisfies string | undefined;
page.flash.toast satisfies string | undefined;
usePage<{ idea: { title: string } }>().props.idea.title satisfies string;

createInertiaApp({ owner: () => createOwner({}), live: echo(() => null) });
createInertiaApp({ owner: () => createOwner({ services: { config: { env: 'prod' } } }) });
createForm<{ email: string }>();
useFormContext(document.body)?.validate('title');
WhenMounted;
renderToString(Form).heads[0]?.[0] satisfies string | undefined;
createServer;
void ok;
void result;

// Mistakes the types should catch.
// @ts-expect-error a number is not a field name list
form.touch(1);
// @ts-expect-error not a field of the form
form.reset('body');
// @ts-expect-error votes is a number
form.set('votes', 'two');
// @ts-expect-error useHttp resolves to the declared response type
const wrong: Promise<string> = search.post('/api/search');
// @ts-expect-error not a shared prop
void page.props.auth.team.name;
void wrong;
