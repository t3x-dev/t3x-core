import type { YSchemaRuleSchema } from '../p0/types';

const names = (place = '') => place.split('/').filter(Boolean);

/**
 * Follows a part that got a new name or a new place, in the rules that speak about it. `from` and
 * `to` are places without the `*` of an entry, such as `days/hotel`.
 */
export function movePartInRules(
  rules: readonly YSchemaRuleSchema[],
  from: string,
  to: string
): YSchemaRuleSchema[] {
  const old = names(from);
  const next = names(to);
  /** The new spelling of a place. An entry keeps its `*`, which stands after the name of its part. */
  const moved = (place: string[]): string[] => {
    let matched = 0;
    for (const [index, name] of place.entries()) {
      if (name === '*') continue;
      if (name !== old[matched]) return place;
      matched += 1;
      if (matched < old.length) continue;
      const before = place.slice(0, index);
      const sameParent =
        next.length === old.length && old.slice(0, -1).every((n, i) => n === next[i]);
      return [...(sameParent ? [...before, next.at(-1)!] : next), ...place.slice(index + 1)];
    }
    return place;
  };
  const inside = (at: string[], place: string[], field: string) => {
    const now = moved([...at, ...names(field)]);
    return place.every((name, index) => now[index] === name)
      ? now.slice(place.length).join('/')
      : `/${now.join('/')}`;
  };
  return rules.map((rule) => {
    if (!('kind' in rule) || rule.kind === 'required_relation') return rule;
    const at = names(rule.at);
    const place = moved(at);
    const where = rule.at ? { at: place.join('/') } : {};
    if (rule.kind === 'condition') {
      return {
        ...rule,
        ...where,
        fields: rule.fields.map((field) =>
          field.startsWith('/') ? `/${moved(names(field)).join('/')}` : inside(at, place, field)
        ),
      };
    }
    return {
      ...rule,
      ...where,
      field: inside(at, place, rule.field),
      when: inside(at, place, rule.when),
    };
  });
}
