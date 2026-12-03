import type { ModifierLike } from '@glint/template';
import { get } from 'es-toolkit/compat';

import { defineModifier, type NamedArgs } from '../-private/modifier.ts';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** What `{{bind}}` writes to: a `useForm`/`useHttp` form, or any object with the field. */
interface Bindable {
  set?(field: string, value: unknown): unknown;
  validate?(field: string): unknown;
}

export interface BindSignature {
  Element: Field;
  Args: {
    Positional: [form: object, field: string];
    /** Validate with Precognition: `true` on `change` (blur for text), or the event to listen for. */
    Named: { validate?: boolean | string };
  };
}

function readElement(field: Field, current: unknown): unknown {
  const element = field as HTMLInputElement;
  const select = field as HTMLSelectElement;
  const { type, tagName } = element;

  if (type === 'checkbox') {
    if (Array.isArray(current)) {
      const others = current.filter((item) => item !== element.value);
      return element.checked ? [...others, element.value] : others;
    }

    return element.checked;
  }

  if (type === 'file') {
    return element.multiple ? [...(element.files ?? [])] : (element.files?.[0] ?? null);
  }

  if (tagName === 'SELECT' && element.multiple) {
    return [...select.selectedOptions].map((option) => option.value);
  }

  if ((type === 'number' || type === 'range') && element.value !== '') {
    return element.valueAsNumber;
  }

  return element.value;
}

function writeElement(field: Field, value: unknown): void {
  const element = field as HTMLInputElement;
  const select = field as HTMLSelectElement;
  const { type, tagName } = element;

  if (type === 'checkbox') {
    element.checked = Array.isArray(value) ? value.includes(element.value) : Boolean(value);
  } else if (type === 'radio') {
    element.checked = String(value) === element.value;
  } else if (type === 'file') {
    if (value === null || value === undefined) {
      element.value = '';
    }
  } else if (tagName === 'SELECT' && element.multiple) {
    const values = ((value ?? []) as unknown[]).map(String);
    [...select.options].forEach((option) => (option.selected = values.includes(option.value)));
  } else {
    const next = value === null || value === undefined ? '' : String(value);

    if (element.value !== next) {
      element.value = next;
    }
  }
}

/**
 * Two-way binding between an input and a form field: `<input {{bind this.form "email"}} />`. Works with
 * text inputs, textareas, selects (single and multiple), checkboxes (boolean, or an array of values),
 * radios, number inputs and file inputs. Dot paths such as `"address.city"` reach nested fields.
 *
 * With a Precognition form, `validate=true` checks the field on the server when it changes (on blur for text);
 * `validate="input"` checks as the user types, debounced by the form's validation timeout.
 */
class BindModifier {
  element!: Field;
  form!: Bindable;
  field = '';
  event = 'input';
  validateOn: string | null = null;

  install(element: Field, positional: unknown[], named: NamedArgs): void {
    const [form, field] = positional as [Bindable, string];
    this.element = element;
    this.form = form;
    this.field = field;

    const { type, tagName } = element;
    this.event =
      type === 'checkbox' || type === 'radio' || type === 'file' || tagName === 'SELECT' ? 'change' : 'input';
    element.addEventListener(this.event, this.handle);
    this.listenForValidation(named.validate);

    if (!element.name) {
      element.name = field;
    }

    writeElement(element, get(form, field));
  }

  update(positional: unknown[], named: NamedArgs): void {
    const [form, field] = positional as [Bindable, string];
    this.form = form;
    this.field = field;
    this.listenForValidation(named.validate);
    writeElement(this.element, get(form, field));
  }

  teardown(): void {
    this.element.removeEventListener(this.event, this.handle);
    this.listenForValidation(false);
  }

  listenForValidation(option: unknown): void {
    const next = option === true ? 'change' : typeof option === 'string' && option ? option : null;

    if (next === this.validateOn) {
      return;
    }

    if (this.validateOn) {
      this.element.removeEventListener(this.validateOn, this.runValidation);
    }

    this.validateOn = next;

    if (next) {
      // Added after `handle`, so the field already holds the new value.
      this.element.addEventListener(next, this.runValidation);
    }
  }

  runValidation = (): void => {
    this.form.validate?.(this.field);
  };

  handle = (): void => {
    const value = readElement(this.element, get(this.form, this.field));

    if (typeof this.form.set === 'function') {
      this.form.set(this.field, value);
    } else {
      (this.form as Record<string, unknown>)[this.field] = value;
    }
  };
}

export default defineModifier(BindModifier) as unknown as ModifierLike<BindSignature>;
