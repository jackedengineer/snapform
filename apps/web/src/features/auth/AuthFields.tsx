import { useState } from 'react';
import type { AuthMode, useAccountForm } from './useAccountForm';

const labels = {
  name: 'Your name',
  email: 'Email address',
  password: 'Password',
};
export function AuthFields({
  mode,
  account: { fields, names, mutation },
}: {
  mode: AuthMode;
  account: ReturnType<typeof useAccountForm>;
}) {
  const [showPassword, setShowPassword] = useState(false);
  return names.map((name) => (
    <div className="field" key={name}>
      <label htmlFor={name}>
        {name === 'password' && mode === 'reset'
          ? 'New password'
          : labels[name]}
      </label>
      <div className={name === 'password' ? 'password-input' : undefined}>
        <input
          id={name}
          name={name}
          required
          type={
            name === 'email'
              ? 'email'
              : name === 'password' && !showPassword
                ? 'password'
                : 'text'
          }
          autoComplete={
            name === 'name'
              ? 'name'
              : name === 'email'
                ? 'email'
                : mode === 'login'
                  ? 'current-password'
                  : 'new-password'
          }
          maxLength={name === 'name' ? 96 : name === 'email' ? 254 : 128}
          value={fields.values[name]}
          onChange={(event) => {
            fields.change(name, event.target.value);
            mutation.reset();
          }}
          onBlur={() => fields.blur(name)}
          aria-invalid={Boolean(fields.errors[name])}
          aria-describedby={`${name}-error ${name === 'password' && mode !== 'login' ? 'password-help' : ''}`}
        />
        {name === 'password' && (
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
          >
            {showPassword ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {name === 'password' && mode !== 'login' && (
        <p id="password-help" className="field-help">
          12–128 characters. Spaces and pasting welcome.
        </p>
      )}
      <p id={`${name}-error`} className="field-error">
        {fields.errors[name]}
      </p>
    </div>
  ));
}
