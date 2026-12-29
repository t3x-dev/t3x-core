import {
  type AppAccess,
  accessModules,
  canWrite,
  withModule,
  writableModules,
} from '@/domain/mcpDelegation';
import s from './AgentAccessDemo.module.css';

/** What an app may change, one module at a time. `most` is what the app asked for or already has. */
export function AccessModules({
  legend,
  access,
  most,
  disabled,
  onChange,
}: {
  legend: string;
  access: AppAccess;
  most: AppAccess;
  disabled: boolean;
  onChange: (access: AppAccess) => void;
}) {
  const allowed = writableModules(most);
  return (
    <fieldset className={s.actions} disabled={disabled}>
      <legend>{legend}</legend>
      {accessModules.map(({ id, name, detail }) => (
        <label key={id} className={s.module}>
          <span>{name}</span>
          <small>{detail}</small>
          <select
            className={s.select}
            aria-label={name}
            value={canWrite(access, id) ? 'write' : 'read'}
            onChange={(event) => onChange(withModule(access, id, event.target.value === 'write'))}
          >
            {allowed.includes(id) && <option value="write">Write</option>}
            <option value="read">Read</option>
          </select>
        </label>
      ))}
    </fieldset>
  );
}
