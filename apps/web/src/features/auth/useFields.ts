import { useState } from 'react';
type Values = Record<string, string>;
// Text fields checked when left and on submit. Once a field shows a problem it
// is checked as the person types, so the message goes the moment it is fixed.
export function useFields<V extends Values>(
  initial: V,
  check: (name: keyof V, value: string) => string | undefined,
) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof V, string>>>({});
  const review = (name: keyof V, value: string) =>
    setErrors((current) => ({ ...current, [name]: check(name, value) }));
  return {
    values,
    errors,
    change<K extends keyof V>(name: K, value: V[K]) {
      setValues((current) => ({ ...current, [name]: value }));
      if (errors[name]) review(name, value);
    },
    blur: (name: keyof V) => review(name, values[name]),
    /** Shows every problem at once; true when there is none. */
    accept(names: readonly (keyof V)[]) {
      const found: Partial<Record<keyof V, string>> = {};
      for (const name of names) found[name] = check(name, values[name]);
      setErrors(found);
      return names.every((name) => !found[name]);
    },
    reset(next: Partial<V> = {}) {
      setValues({ ...initial, ...next });
      setErrors({});
    },
  };
}
