'use client';

import { runRuleExamples } from '@t3x-dev/yschema';
import { isSchemaKey } from '@t3x-dev/yschema/names';
import { Check, FunctionSquare, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NodeRow, NodeRows } from '@/components/changes/NodeRow';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { exampleWords, newFunction, ownFunctions } from '@/domain/schemas/conditionRules';
import { functionProblem } from '@/domain/schemas/fieldValidation';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import { EditButton } from './EditButton';
import s from './SchemaRules.module.css';

/** The text of a function while a person writes it. Only a function that works is kept. */
function FunctionText({
  name,
  value,
  onChange,
}: {
  name: string;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const saved = JSON.stringify(value, null, 2);
  const [text, setText] = useState(saved);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    setText(saved);
    setProblem(undefined);
  }, [saved]);
  return (
    <>
      <Textarea
        aria-label={`Function ${name}`}
        aria-invalid={!!problem}
        className="font-mono text-xs md:text-xs"
        rows={12}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          try {
            const next = JSON.parse(text);
            const wrong = functionProblem(name, next);
            setProblem(wrong);
            if (!wrong && text !== saved) onChange(next);
          } catch {
            setProblem('This is not complete JSON yet.');
          }
        }}
      />
      {problem && (
        <p role="alert" className={s.missing}>
          {problem} It is not saved yet.
        </p>
      )}
    </>
  );
}

/** Rules that people or AI write themselves, as data. T3X runs the examples of each one here. */
export function OwnFunctions({
  definition,
  rules,
  disabled,
  onChange,
}: {
  definition: SchemaDefinition;
  rules: SchemaDefinition[];
  disabled?: boolean;
  onChange?: (definition: SchemaDefinition) => void;
}) {
  const functions = ownFunctions(definition);
  const names = Object.keys(functions);
  const [opened, setOpened] = useState<string>();
  const [editing, setEditing] = useState(false);
  if (!names.length && !onChange) return null;
  function write(name: string, value?: unknown) {
    const { [name]: _old, ...rest } = functions as Record<string, unknown>;
    const next = value === undefined ? rest : { ...functions, [name]: value };
    const { functions: _functions, ...schema } = definition;
    onChange?.(Object.keys(next).length ? { ...schema, functions: next } : schema);
  }
  return (
    <section aria-label="Own functions">
      <div className={s.sectionTitle}>
        <h3>Own functions</h3>
        <span>{names.length}</span>
        {onChange && (
          <button
            type="button"
            className={s.add}
            disabled={disabled}
            onClick={() => {
              let name = 'new_function';
              for (let n = 2; Object.hasOwn(functions, name) || !isSchemaKey(name); n++)
                name = `new_function_${n}`;
              write(name, newFunction);
              setOpened(name);
              setEditing(true);
            }}
          >
            <Plus size={14} aria-hidden="true" />
            Add function
          </button>
        )}
      </div>
      {!names.length && (
        <p>
          For a rule that the conditions cannot say. Describe it in a chat, and AI can write it.
        </p>
      )}
      {names.length > 0 && (
        <NodeRows value="Rule" aside="Used by">
          <div role="tree" aria-label="Own functions">
            {names.map((name) => {
              const rule = functions[name]!;
              const users = rules.filter(({ check }) => check === name).length;
              const open = opened === name;
              const editable = open && editing && !!onChange;
              const problem = open ? functionProblem(name, rule) : undefined;
              return (
                <NodeRow
                  key={name}
                  name={name}
                  path={name}
                  icon={<FunctionSquare size={16} aria-hidden="true" />}
                  value={rule.says}
                  aside={`${users} ${users === 1 ? 'rule' : 'rules'}`}
                  open={open}
                  onOpen={() => {
                    setOpened(open ? undefined : name);
                    setEditing(false);
                  }}
                >
                  <div className={s.details}>
                    {!editable && (
                      <>
                        <p>Takes {rule.takes?.join(', ')}</p>
                        {problem ? (
                          <p role="alert" className={s.missing}>
                            {problem}
                          </p>
                        ) : (
                          <ul className={s.examples} aria-label="Examples">
                            {runRuleExamples(rule).map(({ values, expected }, index) => (
                              <li key={`${index} ${expected}`}>
                                {expected === 'fits' ? (
                                  <Check size={14} role="img" aria-label="Fits" />
                                ) : (
                                  <X size={14} role="img" aria-label="Breaks the rule" />
                                )}
                                {exampleWords(values)}
                              </li>
                            ))}
                          </ul>
                        )}
                        <pre className={s.code}>{JSON.stringify(rule.check, null, 2)}</pre>
                      </>
                    )}
                    {onChange && (
                      <EditButton
                        what={`function ${name}`}
                        editing={editable}
                        disabled={disabled}
                        onChange={setEditing}
                      />
                    )}
                    {editable && (
                      <div className={s.form}>
                        <FunctionText
                          name={name}
                          value={rule}
                          onChange={(next) => write(name, next)}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          type="button"
                          disabled={users > 0}
                          title={users ? 'A rule uses this function.' : undefined}
                          onClick={() => {
                            setOpened(undefined);
                            write(name);
                          }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Remove function
                        </Button>
                      </div>
                    )}
                  </div>
                </NodeRow>
              );
            })}
          </div>
        </NodeRows>
      )}
    </section>
  );
}
