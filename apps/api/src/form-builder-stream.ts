/**
 * Reads Claude's form-building reply, `{"operations":[{…},{…}]}`, as it
 * streams in and hands over each operation the moment its closing brace
 * arrives, so the owner sees questions appear one by one. Chunks may split
 * anywhere, including inside strings and escapes. An object that doesn't
 * parse is passed on as `undefined`, so the contract counts it as skipped.
 */
export function operationReader() {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let captured = '';
  return (chunk: string): unknown[] => {
    const found: unknown[] = [];
    for (const character of chunk) {
      if (depth >= 3) captured += character;
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === '{' || character === '[') {
        depth += 1;
        if (depth === 3) captured = character;
      } else if (character === '}' || character === ']') {
        depth -= 1;
        if (depth === 2) {
          try {
            found.push(JSON.parse(captured));
          } catch {
            found.push(undefined);
          }
          captured = '';
        }
      }
    }
    return found;
  };
}
