import {
  createForm,
  createInertiaApp,
  createOwner,
  Form,
  useForm,
  useFormContext,
  useHttp,
  WhenMounted,
} from 'inertia-ember';
import { echo } from 'inertia-ember/echo';
import createServer, { renderToString } from 'inertia-ember/server';

const form = useForm('post', '/ideas', { title: '', votes: 0 });
form.title satisfies string;
form.validate('title').touch('title');
const ok: boolean = form.valid('title') && form.invalid('votes') && form.touched();
form.setValidationTimeout(300).withAllErrors().submit();

const search = useHttp<{ q: string }, { id: number }[]>({ q: '' });
const result: Promise<{ id: number }[] | undefined> = search.get('/api/search');
search.response?.[0]?.id;

createInertiaApp({ owner: () => createOwner({}), live: echo(() => null) });
createForm() satisfies typeof Form;
useFormContext(document.body)?.validate('title');
WhenMounted;
renderToString(Form).heads[0]?.[0] satisfies string | undefined;
createServer;
void ok;
void result;

// Mistakes the types should catch.
// @ts-expect-error a number is not a field name list
form.touch(1);
// @ts-expect-error useHttp resolves to the declared response type
const wrong: Promise<string> = search.post('/api/search');
void wrong;
