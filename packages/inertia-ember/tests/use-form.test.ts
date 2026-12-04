import { afterEach, describe, expect, it, vi } from 'vitest';

import useForm from '../src/use-form.ts';

afterEach(() => vi.restoreAllMocks());

describe('useForm', () => {
  it('exposes each field and knows when it changed', () => {
    const form = useForm({ title: 'Draft', tags: [] });

    expect(form.title).toBe('Draft');
    expect(form.isDirty).toBe(false);

    form.title = 'Final';

    expect(form.title).toBe('Final');
    expect(form.isDirty).toBe(true);
    expect(form.data()).toEqual({ title: 'Final', tags: [] });
  });

  it('sets nested values with dot paths without sharing the defaults', () => {
    const form = useForm({ address: { city: 'Monterrey', zip: '64000' } });

    form.set('address.city', 'Saltillo');

    expect(form.address).toEqual({ city: 'Saltillo', zip: '64000' });
    expect((form._defaults.address as { city: string }).city).toBe('Monterrey');
  });

  it('resets everything or only the fields asked for', () => {
    const form = useForm({ title: 'a', body: 'b' });
    form.set({ title: 'x', body: 'y' });

    form.reset('body');
    expect(form.data()).toEqual({ title: 'x', body: 'b' });

    form.reset();
    expect(form.data()).toEqual({ title: 'a', body: 'b' });
  });

  it('takes the current data as the new defaults', () => {
    const form = useForm({ title: 'a' });
    form.title = 'b';

    form.defaults();

    expect(form.isDirty).toBe(false);
    form.title = 'c';
    form.reset();
    expect(form.title).toBe('b');
  });

  it('sets and clears errors', () => {
    const form = useForm({ title: '', body: '' });

    form.setError({ title: 'Too short', body: 'Required' });
    expect(form.hasErrors).toBe(true);
    expect(form.invalid('title')).toBe(true);

    form.clearErrors('title');
    expect(form.errors).toEqual({ body: 'Required' });

    form.clearErrors();
    expect(form.hasErrors).toBe(false);
  });

  it('sends data through transform', () => {
    const form = useForm({ title: '  spaced  ' }).transform((data) => ({ ...data, title: data.title.trim() }));

    expect(form._transformed()).toEqual({ title: 'spaced' });
    expect(form.title).toBe('  spaced  ');
  });

  it('warns about fields that would hide form methods', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    useForm({ errors: 1, reset: 2, title: '' });

    expect(error).toHaveBeenCalledWith(expect.stringContaining('errors, reset'));
  });

  it('needs a method and URL to submit without Precognition', () => {
    expect(() => useForm({}).submit()).toThrow(/needs a method and URL/);
  });

  it('turns on Precognition from (method, url, data)', () => {
    const form = useForm('post', '/ideas', { title: '' });

    expect(form.validator()).not.toBeNull();
    expect(form._precognitionEndpoint?.()).toEqual({ method: 'post', url: '/ideas' });
  });

  it('refuses to validate without Precognition', () => {
    expect(() => useForm({ title: '' }).validate('title')).toThrow(/needs Precognition/);
  });
});

describe('createForm', () => {
  it('returns the <Form> component', async () => {
    const { createForm, Form } = await import('../src/index.ts');

    expect(createForm()).toBe(Form);
  });
});

describe('useForm methods', () => {
  it('are bound, so they work when passed around on their own', () => {
    const form = useForm({ title: 'a' });
    const { reset, set, clearErrors, setError } = form;

    set('title', 'b');
    setError('title', 'Too short');
    expect(form.title).toBe('b');
    expect(form.errors.title).toBe('Too short');

    clearErrors();
    reset();
    expect(form.errors).toEqual({});
    expect(form.title).toBe('a');
  });

  it('keeps a field that shares a name with nothing it binds', () => {
    const form = useForm({ email: 'a@b.c' });
    expect(form.email).toBe('a@b.c');
  });

  it('hands optimistic callbacks the props and the form data', async () => {
    const { router } = await import('@inertiajs/core');
    const post = vi.spyOn(router, 'post').mockImplementation(() => {});
    const optimistic = vi.fn(() => ({ count: 2 }));
    const form = useForm({ title: 'New' });

    form.post('/ideas', { optimistic });
    const options = post.mock.calls[0]![2] as { optimistic: (props: object) => object };

    expect(options.optimistic({ count: 1 })).toEqual({ count: 2 });
    expect(optimistic).toHaveBeenCalledWith({ count: 1 }, { title: 'New' });
  });
});

describe('useForm methods as event handlers', () => {
  it('ignore the event an {{on}} handler adds', async () => {
    const { router } = await import('@inertiajs/core');
    const put = vi.spyOn(router, 'put').mockImplementation(() => {});
    const form = useForm('put', '/ideas/1', { title: 'a' });
    form.title = 'b';
    form.setError('title', 'Nope');

    form.reset(new Event('click') as never);
    form.clearErrors(new Event('click') as never);
    expect(form.title).toBe('a');
    expect(form.errors).toEqual({});

    const submit = new Event('submit', { cancelable: true });
    form.submit(submit as never);
    expect(submit.defaultPrevented).toBe(true);
    expect(put).toHaveBeenCalledWith('/ideas/1', { title: 'a' }, expect.any(Object));
  });
});

describe('useForm isDirty tracking', () => {
  it('tracks scalar, nested, dynamic, reset, and defaults changes without calling data()', () => {
    const form = useForm({ title: 'Initial', nested: { city: 'Monterrey' }, tags: ['a'] });
    const dataSpy = vi.spyOn(form, 'data');

    expect(form.isDirty).toBe(false);
    expect(form.isDirty).toBe(false);
    expect(dataSpy).not.toHaveBeenCalled();

    form.title = 'Changed';
    expect(form.isDirty).toBe(true);
    form.title = 'Initial';
    expect(form.isDirty).toBe(false);

    form.set('nested.city', 'Austin');
    expect(form.isDirty).toBe(true);
    form.reset('nested.city');
    expect(form.isDirty).toBe(false);

    // Adding a dynamic key not present in defaults marks the form dirty.
    (form as unknown as { set(k: string, v: unknown): void }).set('extra', undefined);
    expect(form.isDirty).toBe(true);

    form.defaults();
    expect(form.isDirty).toBe(false);
    expect(dataSpy).toHaveBeenCalledTimes(1); // only from defaults(), never from isDirty
  });
});
