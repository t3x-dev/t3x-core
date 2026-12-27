/** What a Schema does with a field it does not describe. An omitted flag means flexible. */
export function undeclaredFieldPolicy(definition: { strict?: unknown }): string {
  return definition.strict === true
    ? 'Strict · fields it does not describe are rejected'
    : 'Flexible · fields it does not describe are allowed';
}
